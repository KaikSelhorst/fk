export const load = ({ params }: { params: { slug: string } }) => ({ title: params.slug });
export default (p: { data: { title: string } }) => <h1>{p.data.title}</h1>;
