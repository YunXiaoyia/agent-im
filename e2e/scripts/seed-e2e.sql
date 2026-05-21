PRAGMA foreign_keys = OFF;

DELETE FROM agent_invocations;
DELETE FROM audit_logs;
DELETE FROM messages;
DELETE FROM thread_members;
DELETE FROM threads;
DELETE FROM agent_skills;
DELETE FROM skills;
DELETE FROM agent_configs;
DELETE FROM users;

INSERT INTO users (id, username, password, nickname, type, status, isAdmin, createdAt, updatedAt) VALUES
  ('user-system', 'system', NULL, 'System', 'SYSTEM', 'OFFLINE', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('user-alice', 'alice', '$2a$10$w0Y0dYeNCDfA0ahCl8ZJJ.7Z4fIVaOBbCjNRJkm1pUw0bU5flytu6', 'Alice', 'HUMAN', 'OFFLINE', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('user-bob', 'bob', '$2a$10$w0Y0dYeNCDfA0ahCl8ZJJ.7Z4fIVaOBbCjNRJkm1pUw0bU5flytu6', 'Bob', 'HUMAN', 'OFFLINE', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('agent-pm', 'pm', NULL, 'PM Agent', 'AGENT', 'OFFLINE', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('agent-architect', 'architect', NULL, 'Architect Agent', 'AGENT', 'OFFLINE', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('agent-dev', 'dev', NULL, 'Dev Agent', 'AGENT', 'OFFLINE', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('agent-qa', 'qa', NULL, 'QA Agent', 'AGENT', 'OFFLINE', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('agent-designer', 'designer', NULL, 'Designer Agent', 'AGENT', 'OFFLINE', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO agent_configs (id, userId, role, provider, model, systemPrompt, parameters, createdAt, updatedAt) VALUES
  ('config-pm', 'agent-pm', 'PM', 'mock', 'mock', 'You are a project manager agent. You coordinate tasks and track progress.', '{"a2aStrategy":"serial"}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('config-architect', 'agent-architect', 'ARCHITECT', 'mock', 'mock', 'You are a software architect. You design systems and review technical decisions.', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('config-dev', 'agent-dev', 'DEV', 'mock', 'mock', 'You are a developer agent. You write and review code.', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('config-qa', 'agent-qa', 'QA', 'mock', 'mock', 'You are a QA agent. You generate tests and report bugs.', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('config-designer', 'agent-designer', 'DESIGNER', 'mock', 'mock', 'You are a designer agent. You create UI/UX designs and review visuals.', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO skills (id, name, description, handler, createdAt) VALUES
  ('skill-task-assign', 'task_assign', 'Assign tasks to team members', 'mock', CURRENT_TIMESTAMP),
  ('skill-progress-track', 'progress_track', 'Track project progress', 'mock', CURRENT_TIMESTAMP),
  ('skill-coordination', 'coordination', 'Coordinate between team members', 'mock', CURRENT_TIMESTAMP),
  ('skill-design-review', 'design_review', 'Review system designs', 'mock', CURRENT_TIMESTAMP),
  ('skill-tech-decision', 'tech_decision', 'Make technical decisions', 'mock', CURRENT_TIMESTAMP),
  ('skill-api-design', 'api_design', 'Design APIs', 'mock', CURRENT_TIMESTAMP),
  ('skill-db-schema-design', 'db_schema_design', 'Design database schemas', 'mock', CURRENT_TIMESTAMP),
  ('skill-code-gen', 'code_gen', 'Generate code', 'mock', CURRENT_TIMESTAMP),
  ('skill-code-review', 'code_review', 'Review code', 'mock', CURRENT_TIMESTAMP),
  ('skill-debug', 'debug', 'Debug issues', 'mock', CURRENT_TIMESTAMP),
  ('skill-refactor', 'refactor', 'Refactor code', 'mock', CURRENT_TIMESTAMP),
  ('skill-test-case-gen', 'test_case_gen', 'Generate test cases', 'mock', CURRENT_TIMESTAMP),
  ('skill-bug-report', 'bug_report', 'Report bugs', 'mock', CURRENT_TIMESTAMP),
  ('skill-coverage-check', 'coverage_check', 'Check test coverage', 'mock', CURRENT_TIMESTAMP),
  ('skill-automation-test', 'automation_test', 'Write automation tests', 'mock', CURRENT_TIMESTAMP),
  ('skill-ui-design', 'ui_design', 'Design UI', 'mock', CURRENT_TIMESTAMP),
  ('skill-prototype-gen', 'prototype_gen', 'Generate prototypes', 'mock', CURRENT_TIMESTAMP),
  ('skill-visual-review', 'visual_review', 'Review visuals', 'mock', CURRENT_TIMESTAMP),
  ('skill-design-system', 'design_system', 'Maintain design system', 'mock', CURRENT_TIMESTAMP);

INSERT INTO agent_skills (id, agentId, skillId) VALUES
  ('as-pm-task', 'agent-pm', 'skill-task-assign'),
  ('as-pm-progress', 'agent-pm', 'skill-progress-track'),
  ('as-pm-coordination', 'agent-pm', 'skill-coordination'),
  ('as-architect-design', 'agent-architect', 'skill-design-review'),
  ('as-architect-tech', 'agent-architect', 'skill-tech-decision'),
  ('as-architect-api', 'agent-architect', 'skill-api-design'),
  ('as-architect-db', 'agent-architect', 'skill-db-schema-design'),
  ('as-dev-code', 'agent-dev', 'skill-code-gen'),
  ('as-dev-review', 'agent-dev', 'skill-code-review'),
  ('as-dev-debug', 'agent-dev', 'skill-debug'),
  ('as-dev-refactor', 'agent-dev', 'skill-refactor'),
  ('as-qa-case', 'agent-qa', 'skill-test-case-gen'),
  ('as-qa-bug', 'agent-qa', 'skill-bug-report'),
  ('as-qa-coverage', 'agent-qa', 'skill-coverage-check'),
  ('as-qa-auto', 'agent-qa', 'skill-automation-test'),
  ('as-designer-ui', 'agent-designer', 'skill-ui-design'),
  ('as-designer-prototype', 'agent-designer', 'skill-prototype-gen'),
  ('as-designer-visual', 'agent-designer', 'skill-visual-review'),
  ('as-designer-system', 'agent-designer', 'skill-design-system');

INSERT INTO threads (id, type, name, createdAt, updatedAt) VALUES
  ('thread-alice-bob', 'DIRECT', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO thread_members (id, threadId, userId, joinedAt) VALUES
  ('tm-alice-direct', 'thread-alice-bob', 'user-alice', CURRENT_TIMESTAMP),
  ('tm-bob-direct', 'thread-alice-bob', 'user-bob', CURRENT_TIMESTAMP);

PRAGMA foreign_keys = ON;
