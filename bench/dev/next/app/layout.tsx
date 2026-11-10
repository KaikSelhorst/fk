export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="page">
          <header>
            <a href="/">blog</a>
          </header>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
