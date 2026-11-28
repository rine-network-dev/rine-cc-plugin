import type { RineEntry } from '../types/index'

export const DIR = '/rine'

export function makeEntry(over: Partial<RineEntry> = {}): RineEntry {
  return {
    id: 'm-1',
    from: 'bob@acme.rine.network',
    fromAgentId: 'agent-bob',
    group: null,
    groupId: null,
    type: 'rine.v1.dm',
    conversationId: null,
    encryption: 'hpke-hybrid-v2',
    createdAt: '2026-10-02T10:00:00Z',
    receivedAt: 1_000_000,
    list: 'none',
    disposition: 'notified',
    state: 'unread',
    rowIndex: null,
    isWebhook: false,
    ...over
  }
}

/** An agent id as the server issues it; each agent keeps its own state folder. */
export const AGENT = '1b4e28ba-2fa1-41d2-883f-0016d3cca427'
export const OTHER_AGENT = '9c858901-8a57-4791-81fe-4c455b099bc9'
