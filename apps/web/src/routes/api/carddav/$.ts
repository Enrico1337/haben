import { createFileRoute } from "@tanstack/react-router";
import { handleCardDavRequest } from "../../../server/modules/carddav/index.ts";

/**
 * Adressbuch per CardDAV, nur zum Lesen (#3554): alle Pfade unter /api/carddav gehen an handleCardDavRequest. ANY, weil
 * Adressbuch-Apps auch PROPFIND und REPORT schicken, die keine eigene Methode der Server-Route haben.
 */
export const Route = createFileRoute("/api/carddav/$")({
  server: {
    handlers: {
      ANY: ({ request }) => handleCardDavRequest(request),
    },
  },
});
