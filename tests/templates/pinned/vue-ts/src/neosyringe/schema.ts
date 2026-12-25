import { z } from 'zod';

export const userSchema = z.object({ id: z.uuid(), name: z.string() });
