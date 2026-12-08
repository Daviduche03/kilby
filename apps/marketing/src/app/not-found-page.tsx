import { Link } from "@tanstack/react-router";

export function NotFoundPage() {
  return (
    <main id="main" className="p-8">
      <h1 className="text-2xl font-semibold">Not found</h1>
      <Link to="/" className="mt-4 inline-block text-sm underline">
        Home
      </Link>
    </main>
  );
}
