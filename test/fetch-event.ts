import { NextRequest } from "next/server";
import { NextFetchEvent } from "next/dist/server/web/spec-extension/fetch-event";

/* next/server exports NextFetchEvent only as a type, so importing it from there typechecks but throws at runtime. */
export function anEvent(): NextFetchEvent {
  return new NextFetchEvent({
    request: new NextRequest("http://127.0.0.1:3210/"),
    page: "/",
    context: undefined,
  });
}
