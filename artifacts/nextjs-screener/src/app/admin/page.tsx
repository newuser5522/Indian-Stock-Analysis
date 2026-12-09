"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Shield, Trash2, Users } from "lucide-react";
import { apiUrl } from "@/lib/api-url";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

interface AdminUser {
  id: number;
  email: string;
  name: string;
  createdAt: string;
}

export default function AdminPage() {
  const queryClient = useQueryClient();
  const { data: users = [], isLoading, error } = useQuery<AdminUser[]>({
    queryKey: ["admin-users"],
    queryFn: async () => {
      const response = await fetch(apiUrl("/admin/users"));
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not load users");
      return body as AdminUser[];
    },
  });
  const deleteUser = useMutation({
    mutationFn: async (id: number) => {
      const response = await fetch(apiUrl(`/admin/users/${id}`), { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not delete user");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success("User and associated data deleted");
    },
    onError: (cause: Error) => toast.error(cause.message),
  });

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-center gap-3">
        <Shield className="h-6 w-6 text-primary" />
        <div>
          <h1 className="text-2xl font-bold">Admin dashboard</h1>
          <p className="text-sm text-muted-foreground">Manage registered user accounts</p>
        </div>
      </header>
      {error instanceof Error && (
        <div role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm text-destructive">
          {error.message}
        </div>
      )}
      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <Users className="h-4 w-4" />
          <h2 className="font-semibold">Users</h2>
          <span className="ml-auto text-xs text-muted-foreground">{users.length}</span>
        </div>
        {isLoading ? (
          <p className="p-4 text-sm text-muted-foreground">Loading users…</p>
        ) : users.length === 0 && !error ? (
          <p className="p-4 text-sm text-muted-foreground">No registered users.</p>
        ) : (
          <div className="divide-y">
            {users.map((user) => (
              <div key={user.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{user.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                </div>
                <time className="text-xs text-muted-foreground" dateTime={user.createdAt}>
                  {new Date(user.createdAt).toLocaleDateString()}
                </time>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={deleteUser.isPending}
                  onClick={() => {
                    if (window.confirm(`Permanently delete ${user.email} and their portfolio/watchlist data?`)) {
                      deleteUser.mutate(user.id);
                    }
                  }}
                  aria-label={`Delete ${user.email}`}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
