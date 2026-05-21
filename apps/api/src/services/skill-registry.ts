import { SkillDTO } from '@agent-im/shared';

export interface SkillHandlerContext {
  agentId: string;
  agentName: string;
  role: string;
  threadId: string;
  input: string;
  parameters?: Record<string, unknown>;
}

export interface SkillHandlerResult {
  success: boolean;
  output: string;
  error?: string;
}

export type SkillHandler = (context: SkillHandlerContext) => Promise<SkillHandlerResult> | SkillHandlerResult;

export interface SkillDefinition {
  name: string;
  description: string;
  handler: SkillHandler;
}

export class SkillRegistry {
  private skills = new Map<string, SkillDefinition>();

  register(name: string, definition: SkillDefinition): void {
    this.skills.set(name, definition);
  }

  unregister(name: string): void {
    this.skills.delete(name);
  }

  get(name: string): SkillDefinition | undefined {
    return this.skills.get(name);
  }

  has(name: string): boolean {
    return this.skills.has(name);
  }

  list(): SkillDefinition[] {
    return Array.from(this.skills.values());
  }

  async execute(name: string, context: SkillHandlerContext): Promise<SkillHandlerResult> {
    const skill = this.skills.get(name);
    if (!skill) {
      return { success: false, output: '', error: `Skill "${name}" not found in registry` };
    }
    try {
      const result = await skill.handler(context);
      return result;
    } catch (err: any) {
      return { success: false, output: '', error: err.message || String(err) };
    }
  }
}

export const skillRegistry = new SkillRegistry();

// Default mock skill handlers
function createMockHandler(skillName: string): SkillHandler {
  return (context: SkillHandlerContext) => {
    return {
      success: true,
      output: `[${skillName}] Executed by ${context.agentName} (${context.role}) for thread ${context.threadId}. Input: "${context.input}"`,
    };
  };
}

export function registerDefaultMockSkills(): void {
  const defaultSkillNames = [
    'task_assign',
    'progress_track',
    'coordination',
    'design_review',
    'tech_decision',
    'api_design',
    'db_schema_design',
    'code_gen',
    'code_review',
    'debug',
    'refactor',
    'test_case_gen',
    'bug_report',
    'coverage_check',
    'automation_test',
    'ui_design',
    'prototype_gen',
    'visual_review',
    'design_system',
  ];

  for (const name of defaultSkillNames) {
    if (!skillRegistry.has(name)) {
      skillRegistry.register(name, {
        name,
        description: `Mock handler for ${name}`,
        handler: createMockHandler(name),
      });
    }
  }
}
