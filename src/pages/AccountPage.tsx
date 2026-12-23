import { Link } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'

export function AccountPage() {
  const { user, profile, role } = useAuth()
  return <section className="container account-page"><span className="eyebrow">Nemrod</span><h1>Moje konto</h1><dl><dt>Użytkownik</dt><dd>{profile?.displayName || user?.displayName}</dd><dt>E-mail</dt><dd>{user?.email}</dd><dt>Rola</dt><dd>{role === 'admin' ? 'Administrator' : 'Członek'}</dd></dl><p>Treści dla członków są dostępne w menu „O kole” i „Informacje” oraz we wspólnych aktualnościach.</p>{role === 'admin' && <p><Link to="/panel/uzytkownicy">Zarządzaj użytkownikami i wyślij link do ustawienia hasła</Link></p>}<Link to="/aktualnosci">Przejdź do aktualności</Link></section>
}
