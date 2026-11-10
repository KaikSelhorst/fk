import { getPost } from "../../../lib/data";
// a promise: streamed
export const load = ({ params }) => ({ post: getPost(params.slug) });
