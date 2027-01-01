import { Container, getContainer } from "@cloudflare/containers";

/** Runs the face-blur engine in a container that starts on demand and sleeps when idle. */
export class BlurContainer extends Container {
  defaultPort = 8080;
  sleepAfter = "1m";
  enableInternet = false; // photos never leave the container
}

// No public URL (workers_dev and routes are off): only the website's service binding can call this.
export default {
  fetch: (req: Request, env: { BLUR_CONTAINER: Parameters<typeof getContainer<BlurContainer>>[0] }) => getContainer(env.BLUR_CONTAINER).fetch(req),
};
