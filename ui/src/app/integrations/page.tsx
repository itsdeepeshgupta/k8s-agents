import { Plug } from "lucide-react";
import PlaceholderPage from "@/components/ui/PlaceholderPage";

export default function IntegrationsPage() {
  return (
    <PlaceholderPage
      icon={Plug}
      title="Integrations"
      description="Connect external tools and notification channels"
      willDisplay="connected integrations like Slack, PagerDuty, and ArgoCD"
    />
  );
}
