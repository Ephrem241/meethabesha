import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { serve as serveImage } from "./images";

const http = httpRouter();
auth.addHttpRoutes(http);

// Signed, re-authorized profile images (see convex/images.ts).
http.route({ path: "/img", method: "GET", handler: serveImage });

export default http;
