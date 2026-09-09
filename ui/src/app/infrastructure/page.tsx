import { Server } from "lucide-react";
import PlaceholderPage from "@/components/ui/PlaceholderPage";

export default function InfrastructurePage() {
  return (
    <PlaceholderPage
      icon={Server}
      title="Infrastructure"
      description="Nodes, storage, and networking infrastructure"
      willDisplay="node capacity, storage classes, and network topology"
    />
  );
}
