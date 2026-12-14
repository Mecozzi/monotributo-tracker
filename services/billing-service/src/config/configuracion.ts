export const configuracion = () => ({
  puerto: parseInt(process.env.PORT ?? '3001', 10),
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: parseInt(process.env.DB_PORT ?? '5432', 10),
    usuario: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgres',
    nombre: process.env.DB_NAME ?? 'billing',
  },
  outbox: { intervaloMs: parseInt(process.env.OUTBOX_INTERVALO_MS ?? '500', 10) },
  corsOrigenes: (process.env.CORS_ORIGINS ?? 'http://localhost:8080,http://localhost:5173').split(','),
  redis: {
    host: process.env.REDIS_HOST ?? 'localhost',
    port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
  },
});
