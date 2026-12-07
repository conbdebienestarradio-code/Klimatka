import express from "express";
import { requireAuthenticated, requireCompany } from "./auth-middleware.js";
import { authRouter } from "./routes/auth.js";
import { volunteeringRouter } from "./routes/volunteering.js";

export function createServer() {
  const app = express();

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.get("/api/ping", (_req, res) => {
    res.json({ message: process.env.PING_MESSAGE ?? "ping" });
  });

  app.use("/api/auth", authRouter);
  app.use("/api/platform-admin", requireAuthenticated, async (req, res, next) => {
    const { platformAdminRouter } = await import("./routes/platform-admin.js");
    platformAdminRouter(req, res, next);
  });
  app.use("/api/environment", requireAuthenticated, requireCompany, async (req, res, next) => {
    const { environmentRouter } = await import("./routes/environment.js");
    environmentRouter(req, res, next);
  });

  app.use("/api/volunteering", requireAuthenticated, requireCompany, volunteeringRouter);
  app.use("/api/volunteering", (error: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 500;
    res.status(status).json({ message: status === 500 ? "No se pudo procesar la solicitud de voluntariado." : "Solicitud de voluntariado inválida." });
  });

  return app;
}
