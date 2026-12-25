import { z } from 'zod';

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  sort: z.string().max(40).optional(),
  dir: z.enum(['asc', 'desc']).default('desc'),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  status: z.string().max(40).optional(),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const paginate = <T>(items: T[], total: number, page: number, pageSize: number): Paginated<T> => ({
  items,
  total,
  page,
  pageSize,
  totalPages: Math.max(1, Math.ceil(total / pageSize)),
});

export const skipTake = (page: number, pageSize: number) => ({ skip: (page - 1) * pageSize, take: pageSize });

/** Whitelisted sort: returns a Prisma orderBy object for an allowed field, or the fallback. */
export function orderBy<T extends string>(sort: string | undefined, dir: 'asc' | 'desc', allowed: readonly T[], fallback: T) {
  const field = (allowed as readonly string[]).includes(sort ?? '') ? (sort as T) : fallback;
  return { [field]: dir } as Record<T, 'asc' | 'desc'>;
}

export const dateRange = (from?: Date, to?: Date) =>
  from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lte: endOfDay(to) } : {}) } : undefined;

export function endOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}
