import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  // Clean up
  await prisma.message.deleteMany();
  await prisma.threadMember.deleteMany();
  await prisma.thread.deleteMany();
  await prisma.agentSkill.deleteMany();
  await prisma.skill.deleteMany();
  await prisma.agentConfig.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash('password', 10);

  // System user for system messages
  const systemUser = await prisma.user.create({
    data: { username: 'system', password: null, nickname: 'System', type: 'SYSTEM', status: 'OFFLINE' },
  });

  // Human users
  const alice = await prisma.user.create({
    data: { username: 'alice', password: passwordHash, nickname: 'Alice', type: 'HUMAN', status: 'OFFLINE' },
  });
  await prisma.$executeRaw`UPDATE users SET isAdmin = ${true} WHERE id = ${alice.id}`;

  const bob = await prisma.user.create({
    data: { username: 'bob', password: passwordHash, nickname: 'Bob', type: 'HUMAN', status: 'OFFLINE' },
  });

  // Agent users with configs
  const pm = await prisma.user.create({
    data: { username: 'pm', password: null, nickname: 'PM Agent', type: 'AGENT', status: 'OFFLINE' },
  });
  await prisma.agentConfig.create({
    data: { userId: pm.id, role: 'PM', provider: 'mock', model: 'mock', systemPrompt: 'You are a project manager agent. You coordinate tasks and track progress.' },
  });

  const architect = await prisma.user.create({
    data: { username: 'architect', password: null, nickname: 'Architect Agent', type: 'AGENT', status: 'OFFLINE' },
  });
  await prisma.agentConfig.create({
    data: { userId: architect.id, role: 'ARCHITECT', provider: 'mock', model: 'mock', systemPrompt: 'You are a software architect. You design systems and review technical decisions.' },
  });

  const dev = await prisma.user.create({
    data: { username: 'dev', password: null, nickname: 'Dev Agent', type: 'AGENT', status: 'OFFLINE' },
  });
  await prisma.agentConfig.create({
    data: { userId: dev.id, role: 'DEV', provider: 'mock', model: 'mock', systemPrompt: 'You are a developer agent. You write and review code.' },
  });

  const qa = await prisma.user.create({
    data: { username: 'qa', password: null, nickname: 'QA Agent', type: 'AGENT', status: 'OFFLINE' },
  });
  await prisma.agentConfig.create({
    data: { userId: qa.id, role: 'QA', provider: 'mock', model: 'mock', systemPrompt: 'You are a QA agent. You generate tests and report bugs.' },
  });

  const designer = await prisma.user.create({
    data: { username: 'designer', password: null, nickname: 'Designer Agent', type: 'AGENT', status: 'OFFLINE' },
  });
  await prisma.agentConfig.create({
    data: { userId: designer.id, role: 'DESIGNER', provider: 'mock', model: 'mock', systemPrompt: 'You are a designer agent. You create UI/UX designs and review visuals.' },
  });

  // Default skills
  const skills = [
    { name: 'task_assign', description: 'Assign tasks to team members', handler: 'mock' },
    { name: 'progress_track', description: 'Track project progress', handler: 'mock' },
    { name: 'coordination', description: 'Coordinate between team members', handler: 'mock' },
    { name: 'design_review', description: 'Review system designs', handler: 'mock' },
    { name: 'tech_decision', description: 'Make technical decisions', handler: 'mock' },
    { name: 'api_design', description: 'Design APIs', handler: 'mock' },
    { name: 'db_schema_design', description: 'Design database schemas', handler: 'mock' },
    { name: 'code_gen', description: 'Generate code', handler: 'mock' },
    { name: 'code_review', description: 'Review code', handler: 'mock' },
    { name: 'debug', description: 'Debug issues', handler: 'mock' },
    { name: 'refactor', description: 'Refactor code', handler: 'mock' },
    { name: 'test_case_gen', description: 'Generate test cases', handler: 'mock' },
    { name: 'bug_report', description: 'Report bugs', handler: 'mock' },
    { name: 'coverage_check', description: 'Check test coverage', handler: 'mock' },
    { name: 'automation_test', description: 'Write automation tests', handler: 'mock' },
    { name: 'ui_design', description: 'Design UI', handler: 'mock' },
    { name: 'prototype_gen', description: 'Generate prototypes', handler: 'mock' },
    { name: 'visual_review', description: 'Review visuals', handler: 'mock' },
    { name: 'design_system', description: 'Maintain design system', handler: 'mock' },
  ];

  const createdSkills: Record<string, string> = {};
  for (const s of skills) {
    const created = await prisma.skill.create({ data: s });
    createdSkills[s.name] = created.id;
  }

  // Bind default skills to agents
  const agentSkillBindings: Record<string, string[]> = {
    [pm.id]: ['task_assign', 'progress_track', 'coordination'],
    [architect.id]: ['design_review', 'tech_decision', 'api_design', 'db_schema_design'],
    [dev.id]: ['code_gen', 'code_review', 'debug', 'refactor'],
    [qa.id]: ['test_case_gen', 'bug_report', 'coverage_check', 'automation_test'],
    [designer.id]: ['ui_design', 'prototype_gen', 'visual_review', 'design_system'],
  };

  for (const [agentId, skillNames] of Object.entries(agentSkillBindings)) {
    for (const skillName of skillNames) {
      const skillId = createdSkills[skillName];
      if (skillId) {
        await prisma.agentSkill.create({
          data: { agentId, skillId },
        });
      }
    }
  }

  // Seed a direct thread between alice and bob
  const thread = await prisma.thread.create({
    data: { type: 'DIRECT' },
  });
  await prisma.threadMember.create({ data: { threadId: thread.id, userId: alice.id } });
  await prisma.threadMember.create({ data: { threadId: thread.id, userId: bob.id } });

  console.log('Seed completed');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
