import test from 'node:test';
import assert from 'node:assert/strict';

const rules = await import('./quote-rules.mjs').catch(() => ({}));
test('parts, labor, fees, discount and tax use exact integer VND', () => {
  assert.equal(typeof rules.priceQuote, 'function');
  assert.deepEqual(rules.priceQuote([
    {kind:'PART',qty:2,price:120000},
    {kind:'LABOR',qty:1,price:150000},
    {kind:'FEE',qty:1,price:20000},
  ], 10000, 30000), {parts_total:240000,labor_total:150000,fee_total:20000,discount:10000,tax:30000,total:430000});
});
test('invalid money, quantities and excessive discounts cannot become quotes', () => {
  assert.equal(typeof rules.priceQuote, 'function');
  for (const items of [[{kind:'PART',qty:1.5,price:2}], [{kind:'FEE',qty:1,price:-1}], [{kind:'LABOR',qty:1e6,price:1e10}]]) {
    assert.throws(() => rules.priceQuote(items,0,0));
  }
  assert.throws(() => rules.priceQuote([],1,0));
  assert.throws(() => rules.priceQuote([],0,0.5));
});
test('supplement refusal resumes repair; base refusal stops repair', () => {
  assert.equal(typeof rules.decisionStatus, 'function');
  assert.equal(rules.decisionStatus({quote_type:'BASE'},'REJECTED'),'REJECTED');
  assert.equal(rules.decisionStatus({quote_type:'SUPPLEMENT',resume_status:'REPAIRING'},'REJECTED'),'REPAIRING');
  assert.equal(rules.decisionStatus({quote_type:'SUPPLEMENT',resume_status:'APPROVED'},'APPROVED'),'APPROVED');
});
