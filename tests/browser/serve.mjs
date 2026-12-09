import { createRoomServer } from '../../server/index.mjs';

// Sixes take all three browsers to the same known landings.
const server = await createRoomServer({ random: () => 0.99 });
await server.listen();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
