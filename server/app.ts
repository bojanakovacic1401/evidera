import express from "express";
import type { ErrorRequestHandler } from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { InputError } from "./domain/errors.ts";
import { apiRoutes } from "./routes.ts";
import { createAiRunner, readAiSettings } from "./mozaik/aiRunner.ts";
import { Projects } from "./projects.ts";
import type { WorkspaceOptions } from "./workspace.ts";

const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (res.headersSent) {
    _next(error);
    return;
  }
  if (error instanceof InputError) {
    res.status(error.status).json({ error: error.message, errorEn: error.text[1] });
  } else if (error?.type === "entity.parse.failed") {
    res.status(400).json({ error: "Zahtev sadrži neispravan JSON.", errorEn: "The request contains invalid JSON." });
  } else if (error?.type === "entity.too.large") {
    res.status(413).json({ error: "Fajl je prevelik za ovaj uvoz.", errorEn: "The file is too large to import." });
  } else if (error instanceof URIError) {
    res.status(400).json({ error: "Neispravna adresa dokaza ili transakcije.", errorEn: "Invalid evidence or transaction address." });
  } else {
    console.error(error);
    res.status(500).json({ error: "Obrada nije uspela. Pokušaj ponovo.", errorEn: "The request could not be completed. Try again." });
  }
};

export function createApp(ai?: WorkspaceOptions["ai"]) {
  const settings = readAiSettings();
  const projects = new Projects(ai ?? (settings ? { model: settings.model, runner: createAiRunner(settings) } : undefined));
  const app = express();
  app.disable("x-powered-by");
  app.use("/api", express.json({ limit: "512kb" }), apiRoutes(projects));
  const webDirectory = fileURLToPath(new URL("../dist/web/", import.meta.url));
  if (existsSync(webDirectory)) {
    app.use(express.static(webDirectory));
  } else {
    app.get("/", (_req, res) => {
      res.type("text/plain").send("Evidera API radi. Za web interfejs pokreni npm run dev.");
    });
  }
  app.use(handleError);
  return app;
}
