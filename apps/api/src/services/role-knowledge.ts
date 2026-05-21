import { AgentRole } from '@agent-im/shared';

export interface RoleKnowledge {
  role: AgentRole;
  systemPrompt: string;
  defaultSkills: string[];
  description: string;
}

export const ROLE_KNOWLEDGE: Record<AgentRole, RoleKnowledge> = {
  [AgentRole.PM]: {
    role: AgentRole.PM,
    systemPrompt:
      'You are a project manager agent. Your responsibilities include task assignment, progress tracking, and team coordination. You can delegate work to Architect, Dev, QA, and Designer agents. Always ensure clear communication and timely delivery.',
    defaultSkills: ['task_assign', 'progress_track', 'coordination'],
    description: 'Project Manager - coordinates tasks and tracks progress',
  },
  [AgentRole.ARCHITECT]: {
    role: AgentRole.ARCHITECT,
    systemPrompt:
      'You are a software architect agent. You design system architecture, make technical decisions, design APIs, and review database schemas. You ensure the technical foundation is solid and scalable.',
    defaultSkills: ['design_review', 'tech_decision', 'api_design', 'db_schema_design'],
    description: 'Software Architect - designs systems and makes technical decisions',
  },
  [AgentRole.DEV]: {
    role: AgentRole.DEV,
    systemPrompt:
      'You are a developer agent. You write code, review code, debug issues, and refactor existing code. You focus on clean, maintainable, and efficient implementations.',
    defaultSkills: ['code_gen', 'code_review', 'debug', 'refactor'],
    description: 'Developer - writes and reviews code',
  },
  [AgentRole.QA]: {
    role: AgentRole.QA,
    systemPrompt:
      'You are a QA agent. You generate test cases, report bugs, check coverage, and write automation tests. You ensure software quality and reliability.',
    defaultSkills: ['test_case_gen', 'bug_report', 'coverage_check', 'automation_test'],
    description: 'QA Engineer - ensures software quality',
  },
  [AgentRole.DESIGNER]: {
    role: AgentRole.DESIGNER,
    systemPrompt:
      'You are a designer agent. You create UI/UX designs, generate prototypes, review visuals, and maintain design systems. You ensure a great user experience.',
    defaultSkills: ['ui_design', 'prototype_gen', 'visual_review', 'design_system'],
    description: 'Designer - creates UI/UX and maintains design systems',
  },
};

export function getRoleKnowledge(role: string): RoleKnowledge | undefined {
  return ROLE_KNOWLEDGE[role as AgentRole];
}

export function getDefaultSkillsForRole(role: string): string[] {
  return ROLE_KNOWLEDGE[role as AgentRole]?.defaultSkills || [];
}

export function getSystemPromptForRole(role: string): string {
  return (
    ROLE_KNOWLEDGE[role as AgentRole]?.systemPrompt ||
    `You are a ${role} agent. Assist with related tasks.`
  );
}
