export default function Loading() {
  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-12">
      <div className="shimmer h-4 w-24 rounded-full" />
      <div className="shimmer h-11 w-1/3 rounded-xl" />
      <div className="shimmer h-64 rounded-[1.5rem]" />
    </div>
  );
}
