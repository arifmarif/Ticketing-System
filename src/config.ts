export const config = {
  port: Number(process.env.PORT ?? 3000),
  nodeEnv: process.env.NODE_ENV ?? "development",
  officeTimezone: process.env.OFFICE_TIMEZONE ?? "Asia/Jakarta",
} as const;
