import Dashboard from "./components/Dashboard";

// The page is a static shell; the dashboard fetches /api/dashboard on the client
// so no Notion or Google token ever reaches the browser.
export default function Home() {
  return <Dashboard />;
}
