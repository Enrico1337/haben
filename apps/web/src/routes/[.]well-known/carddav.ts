import { createFileRoute } from "@tanstack/react-router";
import { handleWellKnown } from "../../server/modules/carddav/index.ts";

/** Einstieg für Adressbuch-Apps (RFC 6764): leitet auf das Adressbuch unter /api/carddav/ weiter */
export const Route = createFileRoute("/.well-known/carddav")({
  server: {
    handlers: {
      ANY: () => handleWellKnown(),
    },
  },
});
