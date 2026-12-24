// fk/api: calls to the app's endpoints, typed from their files.
//
//   import { api } from "fk/api";
//   const res = await api.get("/api/posts/[slug]", { params: { slug } });
//   if (res.status === 401) …               // its body: what the endpoint's error(…, 401) has
//   const post = await res.json();          // status 200: what GET returns, as JSON
//
// A call is a plain fetch to the endpoint's path (the key filled with its
// parameters): it gives the Response, whatever its status; the types tell
// each status's body, from what the handler returns. With fk's types
// (`.fk/routes.d.ts`) a key that is no endpoint, a missing parameter or a
// method the file does not export is an error. Its own entry point: apps
// that do not import it carry none of it.
import { href, type Params, type ParamsOf, type RouteKey, type RouteMap } from "./router";
import type { TypedResponse } from "./routes";

/** What JSON has no form for: a key with it is left out, in an array it is null. */
type Unwritten = undefined | symbol | ((...args: never[]) => unknown);
/** Whether `T` may be one of them (false for unknown and any: the app said nothing of it). */
type MayMiss<T> = unknown extends T ? false : [Extract<T, Unwritten>] extends [never] ? false : true;

/**
 * A value as `JSON.stringify` writes it and `JSON.parse` gives it back: a Date
 * is a string, functions are left out, a key that may be undefined may be
 * missing (`string | undefined`: `?: string`), or null in an array.
 */
export type Json<T> = unknown extends T
  ? T
  : T extends { toJSON(): infer J }
  ? Json<J>
  : T extends string | number | boolean | null
    ? T
    : T extends Unwritten
      ? never
      : T extends readonly (infer U)[]
        ? (Json<U> | (MayMiss<U> extends true ? null : never))[]
        : T extends object
          ? Flat<
              { -readonly [K in keyof T as [Json<T[K]>] extends [never] ? never : MayMiss<T[K]> extends true ? never : K]: Json<T[K]> } & {
                -readonly [K in keyof T as [Json<T[K]>] extends [never] ? never : MayMiss<T[K]> extends true ? K : never]?: Json<T[K]>;
              }
            >
          : never;
/** An intersection as one object type (what an editor shows). */
type Flat<T> = { [K in keyof T]: T[K] };

/** A response with a known status and body (see Reply). */
export interface Typed<T, S extends number> extends Omit<Response, "status" | "ok" | "json"> {
  readonly status: S;
  readonly ok: `${S}` extends `2${string}` ? true : false;
  json(): Promise<T>;
}

/** What a call gives for a handler's result `R`: data is a 200 with it as JSON, undefined a 204, error() its status and body, any other Response untyped. */
export type Reply<R> = R extends TypedResponse<infer T, infer S>
  ? Typed<Json<T>, S>
  : R extends Response
    ? Response
    : R extends undefined | void
      ? Typed<undefined, 204>
      : Typed<Json<R>, 200>;

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** The endpoints that answer `M`: they export it, or mount a router (`fetch`). */
type KeyFor<M extends Method> = RouteKey<"endpoint"> extends infer K extends string
  ? string extends K
    ? string
    : { [E in K]: E extends keyof RouteMap ? (RouteMap[E] extends { module: { [N in M]: unknown } | { fetch: unknown } } ? E : never) : never }[K]
  : never;

/** What endpoint `K` answers to `M`. */
type ReplyOf<K extends string, M extends Method> = K extends keyof RouteMap
  ? RouteMap[K] extends { module: infer Mod }
    ? Mod extends { [N in M]: (...args: never[]) => infer R }
      ? Reply<Awaited<R>>
      : Response
    : Response
  : Response;

/** A call's options: fetch's, the key's `params`, and `json` (a body sent as JSON). */
export type CallOptions<K extends string> = Omit<RequestInit, "method"> & { json?: unknown } & ({} extends ParamsOf<K> ? { params?: ParamsOf<K> } : { params: ParamsOf<K> });

type Call<M extends Method> = <K extends KeyFor<M>>(
  to: K,
  ...options: {} extends ParamsOf<K> ? [options?: CallOptions<K>] : [options: CallOptions<K>]
) => Promise<ReplyOf<K, M>>;

const call =
  (method: Method) =>
  (to: string, o: RequestInit & { json?: unknown; params?: Params } = {}): Promise<Response> => {
    // fetch's options, without fk's own (json, params)
    const { json, params: _, ...rest } = o;
    const init: RequestInit = { ...rest, method };
    if (json !== undefined) {
      init.body = JSON.stringify(json);
      // the caller's headers in any form fetch takes (Headers, pairs, an object); their content type, in any case, wins
      const headers = new Headers(o.headers);
      if (!headers.has("content-type")) headers.set("content-type", "application/json");
      init.headers = headers;
    }
    return fetch(href<string>(to, ...([o] as unknown as [])), init);
  };

/** The app's endpoints, by method: `api.get(key, { params })`, `api.post(key, { params, json })`… */
export const api: { get: Call<"GET">; post: Call<"POST">; put: Call<"PUT">; patch: Call<"PATCH">; delete: Call<"DELETE"> } = {
  get: call("GET") as Call<"GET">,
  post: call("POST") as Call<"POST">,
  put: call("PUT") as Call<"PUT">,
  patch: call("PATCH") as Call<"PATCH">,
  delete: call("DELETE") as Call<"DELETE">,
};
