// The vault's endpoint: behind the folder's middleware too.
import type { HandlerArgs } from "fk/routes";

export const GET = ({ locals }: HandlerArgs) => ({ member: locals.member });
