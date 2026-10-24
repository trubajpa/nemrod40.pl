import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { HttpsError } from 'firebase-functions/v2/https'
import { PASSWORD_RESET_COOLDOWN_MS, passwordResetState, sendNativePasswordReset } from './passwordReset.mjs'

const fail = (code, message) => { throw new HttpsError(code, message) }
const normalize = email => email.toLowerCase()
const activeAdmin = data => data?.active === true && data.role === 'admin'
const publicProfile = data => data ? { active: data.active === true, role: ['admin', 'member'].includes(data.role) ? data.role : null, displayName: data.displayName ?? '' } : null
const iso = value => value?.toDate?.().toISOString() ?? null

export function createUserService(auth, db, { sendReset = email => sendNativePasswordReset(email, auth.app.options.projectId), now = Date.now } = {}) {
  async function actor(request) {
    if (!request.auth?.uid || typeof request.auth.token.email !== 'string') fail('unauthenticated', 'Zaloguj się ponownie.')
    const user = await auth.getUser(request.auth.uid).catch(() => fail('permission-denied', 'Brak uprawnień administratora.'))
    if (user.disabled || !user.email || normalize(user.email) !== normalize(request.auth.token.email)) fail('permission-denied', 'Brak uprawnień administratora.')
    // Use the same canonical identity as the application and Firebase rules.
    return { uid: user.uid, email: normalize(user.email), ref: db.doc(`authorizedUsers/${normalize(user.email)}`) }
  }
  async function requireAdmin(request) {
    const caller = await actor(request)
    if (!activeAdmin((await caller.ref.get()).data())) fail('permission-denied', 'Brak uprawnień administratora.')
    return caller
  }
  return {
    async list(request) {
      const caller = await requireAdmin(request)
      const data = request.data ?? {}
      if (data.pageToken !== undefined && (typeof data.pageToken !== 'string' || data.pageToken.length > 4096)) fail('invalid-argument', 'Nieprawidłowy kursor strony.')
      const limit = data.pageSize ?? 100
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail('invalid-argument', 'Rozmiar strony musi wynosić od 1 do 100.')
      const page = await auth.listUsers(limit, data.pageToken || undefined)
      const profiles = page.users.length ? await db.getAll(...page.users.map(user => db.doc(`authorizedUsers/${normalize(user.email || '__no_email__')}`))) : []
      const requests = page.users.length ? await db.getAll(...page.users.map(user => db.doc(`accessRequests/${user.uid}`))) : []
      // An admin revoked while the list was loading must not receive the result.
      if (!activeAdmin((await caller.ref.get()).data())) fail('permission-denied', 'Brak uprawnień administratora.')
      return { users: page.users.map((user, index) => {
        const profile = publicProfile(profiles[index].data()), access = requests[index].data()
        const active = !user.disabled && profile?.active === true
        return { uid: user.uid, email: user.email ?? '', displayName: profile?.displayName || user.displayName || access?.displayName || '', role: profile?.role ?? null,
          status: active ? 'active' : access?.status === 'pending' ? 'pending' : 'no-access', lastSignInTime: user.metadata.lastSignInTime || null,
          disabled: user.disabled, emailVerified: user.emailVerified, passwordResetState: passwordResetState(user, profile), authorizedUser: profile, accessRequest: access ? { status: access.status, requestedAt: iso(access.requestedAt) } : null }
      }), nextPageToken: page.pageToken ?? null }
    },
    async sendPasswordReset(request) {
      const caller = await requireAdmin(request)
      const { uid, email, requestId, confirmed } = request.data ?? {}
      if (typeof uid !== 'string' || !uid || uid.length > 128 || typeof email !== 'string' || email.length > 320
        || typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/.test(requestId) || confirmed !== true) fail('invalid-argument', 'Potwierdź odbiorcę wiadomości przed wysłaniem.')
      const readTarget = async () => {
        const target = await auth.getUser(uid).catch(() => fail('not-found', 'Nie znaleziono konta odbiorcy. Odśwież listę.'))
        if (!target.email || normalize(target.email) !== normalize(email.trim())) fail('failed-precondition', 'Adres odbiorcy zmienił się. Odśwież listę i potwierdź go ponownie.')
        return target
      }
      const checkTarget = (target, profile) => {
        const state = passwordResetState(target, profile)
        if (state === 'google-only') fail('failed-precondition', 'To konto loguje się przez Google. Użyj logowania Google. Dodanie hasła wymaga osobnego połączenia metod na tym samym koncie po zalogowaniu właściciela.')
        if (state === 'other-provider') fail('failed-precondition', 'To konto korzysta z innej metody logowania. Dodanie hasła wymaga osobnego połączenia metod przez właściciela.')
        if (state !== 'available') fail('failed-precondition', 'Link można wysłać tylko do aktywnego członka z adresem e-mail.')
      }
      const target = await readTarget(), targetRef = db.doc(`authorizedUsers/${normalize(target.email)}`)
      const dispatch = db.doc(`passwordResetDispatches/${encodeURIComponent(uid)}`)
      const reservation = await db.runTransaction(async tx => {
        const [operator, member, previous] = await Promise.all([tx.get(caller.ref), tx.get(targetRef), tx.get(dispatch)])
        if (!activeAdmin(operator.data())) fail('permission-denied', 'Brak uprawnień administratora.')
        checkTarget(target, member.data())
        const old = previous.data(), time = now()
        if (old?.requestId === requestId && old.actorUid === caller.uid && old.status === 'sent') return false
        if ((old?.nextAllowedAt?.toMillis?.() ?? 0) > time) fail('resource-exhausted', 'Wiadomość jest już wysyłana lub została niedawno wysłana. Spróbuj ponownie za 2 minuty.')
        tx.set(dispatch, { actorUid: caller.uid, targetUid: uid, requestId, status: 'sending', reservedAt: Timestamp.fromMillis(time), nextAllowedAt: Timestamp.fromMillis(time + PASSWORD_RESET_COOLDOWN_MS) })
        return true
      })
      if (!reservation) return { ok: true, alreadySent: true }
      try {
        // Recheck identity, email, provider and access immediately before delivery.
        await requireAdmin(request)
        checkTarget(await readTarget(), (await targetRef.get()).data())
        await sendReset(target.email)
      } catch (error) {
        await dispatch.update({ status: 'failed', completedAt: FieldValue.serverTimestamp() }).catch(() => {})
        if (error instanceof HttpsError) throw error
        fail('unavailable', 'Nie udało się potwierdzić wysyłki. Sprawdź skrzynkę i spróbuj ponownie za 2 minuty.')
      }
      try { await dispatch.update({ status: 'sent', completedAt: FieldValue.serverTimestamp() }) }
      catch { fail('unavailable', 'Wiadomość została wysłana, ale nie udało się zapisać potwierdzenia. Sprawdź skrzynkę przed ponowieniem.') }
      return { ok: true, alreadySent: false }
    },
    async change(request) {
      const caller = await requireAdmin(request)
      const { uid, action, role, confirmed } = request.data ?? {}
      if (typeof uid !== 'string' || !uid || uid.length > 128 || !['approve', 'reject', 'role', 'revoke'].includes(action)) fail('invalid-argument', 'Nieprawidłowa operacja.')
      if (action === 'role' && !['member', 'admin'].includes(role)) fail('invalid-argument', 'Nieprawidłowa rola.')
      if (action === 'role' && uid === caller.uid) fail('failed-precondition', 'Nie możesz zmienić własnej roli.')
      if (action === 'revoke' && confirmed !== true) fail('failed-precondition', 'Potwierdź odebranie dostępu.')
      const target = await auth.getUser(uid).catch(() => fail('not-found', 'Nie znaleziono konta Firebase Auth.'))
      if (!target.email) fail('failed-precondition', 'Konto nie ma adresu e-mail.')
      const email = normalize(target.email), ref = db.doc(`authorizedUsers/${email}`), applicationRef = db.doc(`accessRequests/${uid}`)
      const lockRef = db.doc('authorizationControl/adminLock'), auditRef = db.collection('authorizationAudit').doc()
      await db.runTransaction(async tx => {
        // Every permission mutation reads/writes this common lock. Concurrent
        // demotions retry and recount admins against the newly committed state.
        const [callerDoc, lock, current, application, admins] = await Promise.all([
          tx.get(caller.ref), tx.get(lockRef), tx.get(ref), tx.get(applicationRef), tx.get(db.collection('authorizedUsers').where('role', '==', 'admin')),
        ])
        if (!activeAdmin(callerDoc.data())) fail('permission-denied', 'Brak uprawnień administratora.')
        const before = current.data() ?? null, access = application.data()
        let after = before
        if (action === 'approve') {
          if (target.disabled || access?.status !== 'pending' || access.uid !== uid || access.email !== email) fail('failed-precondition', 'Brak zgodnego oczekującego wniosku.')
          if (before?.active === true) fail('failed-precondition', 'Użytkownik ma już aktywny dostęp.')
          const displayName = before?.displayName || access.displayName || target.displayName
          if (!displayName) fail('failed-precondition', 'Konto nie ma imienia i nazwiska.')
          after = { ...before, active: true, role: 'member', displayName }
        } else if (action === 'role') {
          if (before?.active !== true || target.disabled) fail('failed-precondition', 'Zmiana roli wymaga aktywnego dostępu.')
          after = { ...before, role }
        } else if (action === 'revoke') {
          if (before?.active !== true) fail('failed-precondition', 'Użytkownik nie ma aktywnego dostępu.')
          after = { ...before, active: false }
        } else if (access?.status !== 'pending' || access.uid !== uid || access.email !== email) fail('failed-precondition', 'Brak zgodnego oczekującego wniosku.')
        if (activeAdmin(before) && !activeAdmin(after)) {
          const enabled = await Promise.all(admins.docs.filter(item => activeAdmin(item.data())).map(async item => {
            const account = await auth.getUserByEmail(item.id).catch(error => {
              if (error.code === 'auth/user-not-found' || error.code === 'auth/invalid-email') return null
              throw error
            })
            return account && !account.disabled
          }))
          if (enabled.filter(Boolean).length <= 1) fail('failed-precondition', 'Nie można odebrać dostępu ani zdegradować ostatniego aktywnego administratora.')
        }
        const now = FieldValue.serverTimestamp()
        if (action !== 'reject') tx.set(ref, { ...after, updatedAt: now, updatedBy: caller.uid })
        if (action === 'approve' || action === 'reject') tx.update(applicationRef, { status: action === 'approve' ? 'approved' : 'rejected', reviewedAt: now, reviewedBy: caller.uid })
        if (action === 'revoke' && application.exists) tx.update(applicationRef, { status: 'revoked', reviewedAt: now, reviewedBy: caller.uid })
        tx.set(lockRef, { revision: (lock.data()?.revision ?? 0) + 1, updatedAt: now })
        tx.create(auditRef, { actorUid: caller.uid, actorEmail: caller.email, targetUid: uid, targetEmail: email, action, before: publicProfile(before), after: publicProfile(after), createdAt: now })
      })
      return { ok: true }
    },
  }
}
