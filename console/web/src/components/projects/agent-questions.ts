import { createContext, type RefObject, useContext, useLayoutEffect, useRef } from 'react'
import type { AgentChoice, AgentSelection } from '../../../../shared/api'
import { authorizedStamp, type Inspection } from './agent-access'

export interface AgentQuestion {
  id: string
  project: string
  agent: string
  title: string
  open: () => void
}

export const AgentQuestions = createContext<AgentQuestion[]>([])
export const QuestionInbox = createContext<{
  publish: (questions: AgentQuestion[]) => void
  focus: RefObject<AgentSelection | null>
} | null>(null)

export function waitingSessions(
  request: Inspection,
  result: { request: Inspection; view: AgentChoice } | null,
  error: string,
) {
  if (error || !result || result.view.problem || !authorizedStamp(request, result.request, result.view.stamp)) return []
  const sessions = new Map(result.view.sessions.map((session) => [session.id, session]))
  return [...sessions.values()]
    .filter((session) => session.state === 'waiting')
    .sort((a, b) => a.updatedAt - b.updatedAt)
}

export function usePublishQuestions(
  request: Inspection,
  result: { request: Inspection; view: AgentChoice } | null,
  error: string,
  agent: string,
  open: (session: string) => void,
) {
  const inbox = useContext(QuestionInbox)
  const select = useRef(open)
  useLayoutEffect(() => {
    select.current = open
  })
  useLayoutEffect(() => {
    const waiting = waitingSessions(request, result, error)
    if (!inbox || !waiting.length) return
    inbox.publish(
      waiting.map(({ id, title }) => ({
        id,
        title,
        project: request.choice.project,
        agent,
        open: () => {
          inbox.focus.current = { ...request.choice, session: id }
          select.current(id)
        },
      })),
    )
    return () => inbox.publish([])
  }, [inbox, request, result, error, agent])
}
