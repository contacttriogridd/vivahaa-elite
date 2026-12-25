import { applyDecorators, ArgumentMetadata, BadRequestException, Body, PipeTransform, Query, UsePipes } from '@nestjs/common';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import { ZodError, ZodTypeAny, z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

export function zodFieldErrors(err: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.') || '_';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export class ZodPipe<T extends ZodTypeAny> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown, _meta: ArgumentMetadata): z.infer<T> {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      throw new BadRequestException({ message: 'Please correct the highlighted fields', fieldErrors: zodFieldErrors(result.error) });
    }
    return result.data;
  }
}

export const parseWith = <T extends ZodTypeAny>(schema: T, value: unknown): z.infer<T> => new ZodPipe(schema).transform(value, { type: 'body' });

const jsonSchema = (schema: ZodTypeAny) => (zodToJsonSchema as (s: unknown, o: unknown) => unknown)(schema, { target: 'openApi3', $refStrategy: 'none' }) as Record<string, unknown>;

/** Validated body parameter + OpenAPI body schema in one decorator. */
export const ZBody = <T extends ZodTypeAny>(schema: T) => Body(new ZodPipe(schema));
export const ZQuery = <T extends ZodTypeAny>(schema: T) => Query(new ZodPipe(schema));
export const ApiZodBody = (schema: ZodTypeAny) => ApiBody({ schema: jsonSchema(schema) as never });
export const ApiZodQuery = (schema: ZodTypeAny) => {
  const js = jsonSchema(schema) as { properties?: Record<string, unknown> };
  return applyDecorators(
    ...Object.entries(js.properties ?? {}).map(([name, s]) => ApiQuery({ name, required: false, schema: s as never })),
  );
};
export { UsePipes };
