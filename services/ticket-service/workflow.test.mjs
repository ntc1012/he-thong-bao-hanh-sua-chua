import test from 'node:test';
import assert from 'node:assert/strict';
import { actionsFor, canTransition } from './workflow.mjs';

test('staff can cancel every open repair stage but not completed delivery stages', () => {
  for (const role of ['ADMIN', 'RECEPTION']) {
    for (const state of ['RECEIVED', 'DIAGNOSING', 'QUOTED', 'APPROVED', 'REPAIRING', 'REJECTED']) assert(actionsFor(role, state).transitions.includes('CANCELLED'));
    for (const state of ['DONE', 'DELIVERED', 'CANCELLING', 'CANCELLED']) assert(!actionsFor(role, state).transitions.includes('CANCELLED'));
  }
});
test('technicians retain their repair transitions and cannot cancel or assign', () => {
  assert(canTransition('TECHNICIAN', 'RECEIVED', 'DIAGNOSING'));
  assert(canTransition('TECHNICIAN', 'APPROVED', 'REPAIRING'));
  assert(canTransition('TECHNICIAN', 'REPAIRING', 'DONE'));
  assert(!canTransition('TECHNICIAN', 'REPAIRING', 'CANCELLED'));
  assert(!actionsFor('TECHNICIAN', 'REPAIRING').can_reassign);
  assert(!canTransition('CUSTOMER', 'QUOTED', 'APPROVED'));
});
test('internal quote decisions cannot resurrect a cancelling ticket', () => {
  assert(canTransition('CUSTOMER', 'QUOTED', 'APPROVED', { fromParts: true }));
  assert(!canTransition('CUSTOMER', 'CANCELLING', 'APPROVED', { fromParts: true }));
  assert(!canTransition('ADMIN', 'CANCELLED', 'REPAIRING'));
});
test('reassignment policy includes repair and approval, excludes closed tickets', () => {
  for (const state of ['RECEIVED', 'DIAGNOSING', 'QUOTED', 'APPROVED', 'REPAIRING']) assert(actionsFor('RECEPTION', state).can_reassign);
  for (const state of ['DONE', 'DELIVERED', 'REJECTED', 'CANCELLING', 'CANCELLED']) assert(!actionsFor('RECEPTION', state).can_reassign);
});
