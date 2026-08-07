-- Add task_type column to opsn_tasks to distinguish between CHAT and BACKGROUND tasks
ALTER TABLE opsn_tasks ADD COLUMN task_type VARCHAR(50) DEFAULT 'BACKGROUND';

-- Update existing tasks based on some heuristic, e.g., if it has a session_id, it might be a chat task
UPDATE opsn_tasks SET task_type = 'CHAT' WHERE session_id IS NOT NULL;
