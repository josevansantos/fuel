// What the outside world takes per request in every challenge: databases,
// indexes, object storage, embedding models and third-party providers. The
// values are the palette defaults, the same ones every reference uses, and
// `fixedServiceTimes.test.ts` keeps them in step with the palette.
//
// Services, caches, gateways, balancers and brokers stay editable: how much
// work the application does per request is part of the design. The LLM and
// the vector DB derive their latency from their own parameters (tokens,
// index settings), so they are not listed.

import type { FixedServiceTime } from '../simulator/engine/fixedServiceTimes';

export const FIXED_SERVICE_TIMES: readonly FixedServiceTime[] = [
  { kind: 'database', serviceTimeMs: 15 },
  { kind: 'replicatedDb', serviceTimeMs: 15 },
  { kind: 'nosqlDb', serviceTimeMs: 4, writeServiceMs: 2 },
  { kind: 'searchIndex', serviceTimeMs: 15, writeServiceMs: 10 },
  { kind: 'objectStorage', serviceTimeMs: 50 },
  { kind: 'embeddingModel', serviceTimeMs: 40 },
  { kind: 'externalDependency', serviceTimeMs: 80 },
  { kind: 'externalDependency', variant: 'notifications', serviceTimeMs: 150 },
  { kind: 'externalDependency', variant: 'paymentProvider', serviceTimeMs: 300 },
];
