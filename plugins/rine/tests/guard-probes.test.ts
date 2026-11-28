import { test, expect } from 'claude-code/testing'
import { PROBE_ROWS } from './guard-probe-rows'
import { probeMismatches } from './guard-probes'

test('test_checkToolCall_everyAuditProbe_getsItsRecordedVerdict', async () => {
  expect(await probeMismatches(PROBE_ROWS)).toEqual([])
})
