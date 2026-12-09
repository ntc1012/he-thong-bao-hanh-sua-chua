const staffRoles = new Set(['ADMIN', 'RECEPTION']);
const cancellable = new Set(['RECEIVED', 'DIAGNOSING', 'QUOTED', 'APPROVED', 'REPAIRING', 'REJECTED']);
const assignable = new Set(['RECEIVED', 'DIAGNOSING', 'QUOTED', 'APPROVED', 'REPAIRING']);
const technicianTransitions = { RECEIVED: ['DIAGNOSING'], APPROVED: ['REPAIRING'], REPAIRING: ['DONE'] };
const partsTransitions = { DIAGNOSING: ['QUOTED'], QUOTED: ['APPROVED', 'REJECTED'] };

export function actionsFor(role, status) {
  const staff = staffRoles.has(role);
  const transitions = staff
    ? [...(cancellable.has(status) ? ['CANCELLED'] : []), ...(['DONE', 'REJECTED'].includes(status) ? ['DELIVERED'] : [])]
    : role === 'TECHNICIAN' ? [...(technicianTransitions[status] || [])] : [];
  return { transitions, can_reassign: staff && assignable.has(status) };
}
export function canTransition(role, from, to, { fromParts = false } = {}) {
  return (fromParts ? partsTransitions[from] || [] : actionsFor(role, from).transitions).includes(to);
}
