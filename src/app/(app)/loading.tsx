/** Shown instantly while a page's data loads, so navigation never feels stuck. */
export default function AppLoading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="skeleton h-3 w-24" />
      <div className="skeleton mt-4 h-10 w-72 max-w-full" />
      <div className="skeleton mt-3 h-4 w-96 max-w-full" />

      <div className="mt-9 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card p-5">
            <div className="skeleton h-9 w-9" />
            <div className="skeleton mt-4 h-3 w-20" />
            <div className="skeleton mt-2 h-7 w-28" />
          </div>
        ))}
      </div>

      <div className="card mt-6 p-6">
        <div className="skeleton h-4 w-40" />
        <div className="mt-5 space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton h-10 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}
