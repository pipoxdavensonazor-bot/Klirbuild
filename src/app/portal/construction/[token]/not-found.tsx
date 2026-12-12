export const metadata = {
  title: "Lien introuvable — KlirBuild",
  robots: { index: false, follow: false },
};

export default function ConstructionClientPortalNotFound() {
  return (
    <main className="mx-auto max-w-lg px-4 py-16 text-center text-slate-800">
      <h1 className="text-xl font-semibold">Lien introuvable</h1>
      <p className="mt-2 text-sm text-slate-600">
        Ce lien de portail est invalide, expiré ou révoqué.
      </p>
    </main>
  );
}
