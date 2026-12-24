import type { Register } from 'claude-code'
import { ASKED_TOOLS } from './lib/admin-ask'
import type { PostStop } from './lib/post-gate'
import type { SendCall } from './lib/post-target'

/** The call as the event carries it: the tool and its input's fields, the send's recipient and sender among them. */
type AskAdmin = (e: SendCall) => Promise<string | null>
type AskPost = (e: SendCall) => Promise<PostStop | null>

/**
 * The two asks of `classic.PreToolUse`. `askAdmin` is the opt-in ask before a rine admin command or tool (`/rine ask-admin`); `askPost` asks before a
 * post to a group no consent covers (`/rine post-consent`) and refuses a shell send to a group. Each answers why it stops, or null; before the
 * runtime exists neither has anything to say.
 */
export const registerAdmin = (on: Parameters<Register>[0], askAdmin: AskAdmin, askPost: AskPost): void => {
  on('classic.PreToolUse', { tool: ASKED_TOOLS }, async (_$, e, next) => {
    const admin = await askAdmin(e)
    if (admin !== null) return { ask: admin }
    const post = await askPost(e)
    if (post === null) return next(e)
    return post.kind === 'refuse' ? { deny: post.reason } : { ask: post.reason }
  })
}
