import { bothOf, type LocalizedText } from '@dfs/contracts'
import { claudeAuthCopy } from './copy/claude-auth.ts'
import { personalCopy } from './copy/personal.ts'
import { CLAUDE_SUBSCRIPTION } from './edition.ts'

export type ClaudeAuthMode = 'login' | 'apiKey' | 'bedrock' | 'vertex' | 'foundry'
export type ClaudeKeyMode = Exclude<ClaudeAuthMode, 'login'>

export const CLAUDE_AUTH_MODES: readonly ClaudeAuthMode[] = CLAUDE_SUBSCRIPTION
  ? ['login', 'apiKey', 'bedrock', 'vertex', 'foundry']
  : ['apiKey', 'bedrock', 'vertex', 'foundry']

export const DEFAULT_CLAUDE_AUTH_MODE: ClaudeAuthMode = CLAUDE_SUBSCRIPTION ? 'login' : 'apiKey'

export const CLAUDE_AUTH_LABELS: Record<ClaudeAuthMode, LocalizedText> = {
  login: CLAUDE_SUBSCRIPTION ? bothOf(personalCopy, 'terminal') : '',
  apiKey: 'API key',
  bedrock: 'Amazon Bedrock',
  vertex: 'Google Vertex AI',
  foundry: 'Microsoft Foundry',
}

export interface ClaudeCredentialField {
  name: string
  label: LocalizedText
  sensitive: boolean
  required: boolean
  placeholder: LocalizedText
}

export const CLAUDE_CREDENTIAL_FIELDS: Record<ClaudeKeyMode, readonly ClaudeCredentialField[]> = {
  apiKey: [
    { name: 'ANTHROPIC_API_KEY', label: 'API key', sensitive: true, required: true, placeholder: 'sk-ant-api03-…' },
  ],
  bedrock: [
    {
      name: 'AWS_REGION',
      label: bothOf(claudeAuthCopy, 'region'),
      sensitive: false,
      required: true,
      placeholder: 'us-east-1',
    },
    {
      name: 'AWS_PROFILE',
      label: bothOf(claudeAuthCopy, 'awsProfile'),
      sensitive: false,
      required: false,
      placeholder: bothOf(claudeAuthCopy, 'awsDefault'),
    },
    {
      name: 'AWS_BEARER_TOKEN_BEDROCK',
      label: 'Bedrock API key',
      sensitive: true,
      required: false,
      placeholder: bothOf(claudeAuthCopy, 'awsCredentials'),
    },
  ],
  vertex: [
    {
      name: 'CLOUD_ML_REGION',
      label: bothOf(claudeAuthCopy, 'region'),
      sensitive: false,
      required: true,
      placeholder: 'global',
    },
    {
      name: 'ANTHROPIC_VERTEX_PROJECT_ID',
      label: bothOf(claudeAuthCopy, 'projectId'),
      sensitive: false,
      required: true,
      placeholder: '',
    },
  ],
  foundry: [
    {
      name: 'ANTHROPIC_FOUNDRY_RESOURCE',
      label: bothOf(claudeAuthCopy, 'resource'),
      sensitive: false,
      required: true,
      placeholder: '',
    },
    {
      name: 'ANTHROPIC_FOUNDRY_API_KEY',
      label: 'API key',
      sensitive: true,
      required: false,
      placeholder: bothOf(claudeAuthCopy, 'entra'),
    },
  ],
}

export const CLAUDE_PROVIDER_SWITCHES: Partial<Record<ClaudeKeyMode, string>> = {
  bedrock: 'CLAUDE_CODE_USE_BEDROCK',
  vertex: 'CLAUDE_CODE_USE_VERTEX',
  foundry: 'CLAUDE_CODE_USE_FOUNDRY',
}

export const CLAUDE_AUTH_CLEARED_VARIABLES = [
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS',
  'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD',
  'CLAUDE_CODE_USE_MANTLE',
  'CLAUDE_CODE_USE_GATEWAY',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
] as const

export function claudeCredentialField(name: string) {
  for (const fields of Object.values(CLAUDE_CREDENTIAL_FIELDS)) {
    const field = fields.find((candidate) => candidate.name === name)
    if (field) return field
  }
  return null
}
