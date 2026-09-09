import { Users } from "lucide-react";
import PlaceholderPage from "@/components/ui/PlaceholderPage";

export default function UsersRbacPage() {
  return (
    <PlaceholderPage
      icon={Users}
      title="Users & RBAC"
      description="Manage users, roles, and permissions"
      willDisplay="users, roles, and RBAC bindings"
    />
  );
}
