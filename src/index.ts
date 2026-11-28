import { createApp } from "./app";
import { config } from "./config";

const app = createApp();

app.listen(config.port, () => {
  console.log(`Ticketing API listening on port ${config.port}`);
});

export default app;
