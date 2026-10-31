import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { chapaCallback, chapaWebhook } from "./paymentsHttp";

const http = httpRouter();
auth.addHttpRoutes(http);

http.route({ path: "/payments/chapa/webhook", method: "POST", handler: chapaWebhook });
http.route({ path: "/payments/chapa/callback", method: "GET", handler: chapaCallback });
http.route({ path: "/payments/chapa/callback", method: "POST", handler: chapaCallback });

export default http;
