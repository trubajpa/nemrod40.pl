import { Timestamp, collection, doc, increment, onSnapshot, orderBy, query, runTransaction, serverTimestamp } from 'firebase/firestore'
import { validateStatusApproval } from './validation'
import { db } from '../lib/firebase'
import { repairConverter } from './converters'
import type { DeviceStatus, Repair } from './models'
import { logDeviceError, safeSnapshot } from './repositoryUtils'
export type RepairInput={startedAt:Date|null;completedAt:Date;description:string;performedBy:string[];materials:string[];cost:number|null;resolvedIssueIds:string[];conditionBefore:number|null;conditionAfter:number;conditionLabel?:string|null;statusAfterRepair:DeviceStatus;verifiedByUid:string;verifiedByName:string;createdBy:string}
export function buildRepairResolution(issueIds:string[],repairId:string){return issueIds.map(issueId=>({issueId,repairId,status:'usunieta' as const}))}
export function subscribeRepairs(deviceId:string,onData:(x:Repair[])=>void,onError:()=>void){return onSnapshot(query(collection(db,'devices',deviceId,'repairs'),orderBy('completedAt','desc')),s=>onData(safeSnapshot(s,repairConverter)),e=>{logDeviceError('list_repairs',e);onError()})}
export async function addRepair(deviceId: string, input: RepairInput) {
  if (Object.keys(validateStatusApproval(input.statusAfterRepair, undefined)).length) throw new Error('invalid_status_approval')
  return runTransaction(db, async tx => {
    const deviceRef = doc(db, 'devices', deviceId)
    const device = await tx.get(deviceRef)
    if (!device.exists()) throw new Error('device_not_found')
    const issueIds = [...new Set(input.resolvedIssueIds)]
    const issues = await Promise.all(issueIds.map(id => tx.get(doc(db, 'devices', deviceId, 'issues', id))))
    if (issues.some(issue => !issue.exists())) throw new Error('issue_not_found')
    const openIssues = issues.filter(issue => !['usunieta', 'odrzucona'].includes(issue.data()!.status))
    const ref = doc(collection(db, 'devices', deviceId, 'repairs'))
    tx.set(ref, { ...input, resolvedIssueIds: openIssues.map(issue => issue.id), startedAt: input.startedAt ? Timestamp.fromDate(input.startedAt) : null, completedAt: Timestamp.fromDate(input.completedAt), createdAt: serverTimestamp() })
    for (const issue of openIssues) {
      tx.update(issue.ref, { status: 'usunieta', resolvedByRepairId: ref.id, resolvedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: input.createdBy })
    }
    // Reading the device and issues makes concurrent creates/repairs retry against current data.
    const remainingOpenIssues = Math.max(0, (device.data().openIssuesCount ?? 0) - openIssues.length)
    tx.update(deviceRef, { conditionScore: input.conditionAfter, conditionLabel: input.conditionLabel?.trim() || null, status: input.statusAfterRepair, ...(input.statusAfterRepair === 'do_ustalenia' ? { approvedForUse: false } : {}), openIssuesCount: remainingOpenIssues, updatedAt: serverTimestamp(), updatedBy: input.createdBy, version: increment(1) })
    return ref.id
  })
}
