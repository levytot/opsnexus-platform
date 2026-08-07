import { z } from 'zod';

export const TaskSubmitSchema = z.object({
  goal: z.string().min(5, "Goal must be at least 5 characters long")
});

export const TaskApprovalSchema = z.object({
  approved: z.boolean(),
  reason: z.string().optional()
});

// Fastify type provider schemas can go here if using @fastify/type-provider-zod
