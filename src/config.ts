export const config = {
  port: Number(process.env.PORT ?? 3000),
  nodeEnv: process.env.NODE_ENV ?? "development",
  officeTimezone: process.env.OFFICE_TIMEZONE ?? "Asia/Jakarta",
  appUrl: process.env.APP_URL ?? "http://localhost:3000",
} as const;
