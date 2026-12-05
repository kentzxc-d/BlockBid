import PublicHeader from "@/components/PublicHeader";

export default function PublicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      <PublicHeader />
      <main>
        {children}
      </main>
    </>
  );
}
