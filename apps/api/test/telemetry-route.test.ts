import { beforeEach, expect, it, vi } from 'vitest';
import route from '../src/routes/telemetry';

const { dispatch } = vi.hoisted(() => ({
  dispatch: vi.fn(async () => ({
    correlation: { traceparent: 'fixture-parent', traceId: 'fixture-trace' },
  })),
}));

vi.mock('@crawlcheap/engine', () => ({
  SevenSystemTelemetryRouter: class {
    dispatchUnifiedEvent = dispatch;
  },
  resolveCorrelationContext: () => ({ traceId: 'fixture-trace', spanId: 'fixture-span' }),
}));

beforeEach(() => dispatch.mockClear());

async function send(genAiSpan: object) {
  return route.request(
    '/telemetry/events',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eventName: 'fixture', genAiSpan }),
    },
    {},
  );
}

it('translates an existing telemetry client payload to the published span contract', async () => {
  const response = await send({
    name: 'fixture.scrape',
    model: 'fixture-model',
    promptTokens: 0,
    completionTokens: 5,
  });
  expect(response.status).toBe(200);
  expect(dispatch).toHaveBeenCalledWith(
    expect.objectContaining({
      genAiSpan: {
        name: 'fixture.scrape',
        operationName: 'fixture.scrape',
        requestModel: 'fixture-model',
        inputTokens: 0,
        outputTokens: 5,
      },
    }),
  );
});

it('accepts the event without inventing unreported model token counts', async () => {
  const response = await send({ name: 'fixture.scrape', model: 'fixture-model' });
  expect(response.status).toBe(200);
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ genAiSpan: undefined }));
});
