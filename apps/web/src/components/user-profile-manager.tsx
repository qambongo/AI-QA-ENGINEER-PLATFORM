"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  createUserProfile,
  deleteUserProfile,
  updateUserProfile,
} from "@/app/projects/[id]/profiles/actions";
import type { UserProfile } from "@ai-qa/shared";

/**
 * Test persona manager. Passwords are write-only from the browser's
 * perspective: they are submitted over TLS, encrypted server-side, and
 * never displayed or returned again.
 */
export function UserProfileManager({
  projectId,
  profiles,
}: {
  projectId: string;
  profiles: UserProfile[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [adding, setAdding] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent<HTMLFormElement>, existing?: UserProfile) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = existing
        ? await updateUserProfile(projectId, existing.id, formData)
        : await createUserProfile(projectId, formData);
      if (result?.error) {
        setError(result.error);
      } else {
        setError(null);
        setAdding(false);
        setEditing(null);
      }
    });
  }

  const form = (initial?: UserProfile) => (
    <form onSubmit={(e) => submit(e, initial)} className="space-y-3 rounded-md border p-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="profile-name">Profile name</Label>
          <Input id="profile-name" name="name" required defaultValue={initial?.name} placeholder="Manager User" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="profile-role">Role</Label>
          <Input id="profile-role" name="role" required defaultValue={initial?.role} placeholder="Manager" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="profile-username">Username</Label>
          <Input id="profile-username" name="username" defaultValue={initial?.username ?? ""} placeholder="manager@example.com" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="profile-password">
            Password {initial && <span className="text-xs text-muted-foreground">(leave blank to keep current)</span>}
          </Label>
          <Input id="profile-password" name="password" type="password" autoComplete="new-password" placeholder="••••••••" />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="profile-permissions">Permissions (comma-separated allow list)</Label>
        <Input
          id="profile-permissions"
          name="permissions"
          defaultValue={initial?.permissions.join(", ")}
          placeholder="view_employees, edit_employees"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="profile-restrictions">Restrictions (comma-separated deny list)</Label>
        <Input
          id="profile-restrictions"
          name="restrictions"
          defaultValue={initial?.restrictions.join(", ")}
          placeholder="create_employee, delete_employee"
        />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            setAdding(false);
            setEditing(null);
            setError(null);
          }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Test user profiles</CardTitle>
        <CardDescription>
          Personas the AI uses to test the application (not platform accounts). Credentials are
          encrypted at rest and never shown again after saving.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {profiles.map((p) =>
          editing?.id === p.id ? (
            <div key={p.id}>{form(p)}</div>
          ) : (
            <div key={p.id} className="flex items-start justify-between rounded-md border p-4">
              <div className="min-w-0 space-y-1">
                <p className="font-medium">
                  {p.name} <span className="text-sm font-normal text-muted-foreground">— {p.role}</span>
                </p>
                {p.username && <p className="text-sm text-muted-foreground">{p.username}</p>}
                {p.permissions.length > 0 && (
                  <p className="text-xs">
                    <span className="font-medium text-green-700">Can:</span> {p.permissions.join(", ")}
                  </p>
                )}
                {p.restrictions.length > 0 && (
                  <p className="text-xs">
                    <span className="font-medium text-destructive">Cannot:</span> {p.restrictions.join(", ")}
                  </p>
                )}
              </div>
              <div className="ml-4 flex shrink-0 gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => startTransition(() => deleteUserProfile(projectId, p.id).then(() => {}))}
                >
                  Delete
                </Button>
              </div>
            </div>
          )
        )}
        {adding ? form() : (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            Add test user profile
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
