import PublicStoreNavigation from "@/components/layout/public-store-navigation";

export default function PublicLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="public-store-layout">
      <PublicStoreNavigation />
      <div className="public-store-content">{children}</div>
    </div>
  );
}
