export interface Question {
  question: string
  header?: string
  multiSelect?: boolean
  options: { label: string; description?: string }[]
}

export interface ToolInput {
  command?: string
  description?: string
  file_path?: string
  content?: string
  old_string?: string
  new_string?: string
  replace_all?: boolean
  plan?: string
  [key: string]: unknown
}

export interface HookEvent {
  session_id: string
  cwd: string
  hook_event_name?: string
  tool_name: string
  tool_input?: ToolInput
}

interface RequestBase {
  id: string
  session: string
  cwd: string
  tool: string
}

export interface ToolRequest extends RequestBase {
  input: ToolInput
}

export interface QuestionRequest extends RequestBase {
  tool: 'AskUserQuestion'
  input: { questions: Question[] }
}

export type PermissionRequest = ToolRequest | QuestionRequest

export const isQuestion = (request: PermissionRequest): request is QuestionRequest => request.tool === 'AskUserQuestion'

export type Action = 'allow' | 'deny'

export interface Answer {
  action: Action
  comment: string
  answers: Record<string, string>
}

export type Decision =
  | { behavior: 'allow'; updatedInput?: object }
  | { behavior: 'deny'; message: string }

export interface HookReply {
  hookSpecificOutput?: {
    hookEventName?: string
    decision?: Decision
    additionalContext?: string
  }
}
