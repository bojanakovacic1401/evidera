import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT mora biti ceo broj između 1 i 65535.");
}

createApp().listen(port, "127.0.0.1", () => {
  console.log(`Evidera je dostupan na http://127.0.0.1:${port}`);
});
