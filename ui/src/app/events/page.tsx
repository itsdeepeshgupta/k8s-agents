import { CalendarClock } from "lucide-react";
import PlaceholderPage from "@/components/ui/PlaceholderPage";

export default function EventsPage() {
  return (
    <PlaceholderPage
      icon={CalendarClock}
      title="Events"
      description="Raw Kubernetes events across the cluster"
      willDisplay="the raw Kubernetes event stream"
    />
  );
}
