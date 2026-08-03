import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProjectForm } from "@/components/project-form";
import { createProject } from "../actions";

export default function NewProjectPage() {
  return (
    <div className="mx-auto max-w-2xl p-8">
      <Link href="/projects" className="text-sm text-muted-foreground hover:underline">
        ← Back to projects
      </Link>
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>New project</CardTitle>
          <CardDescription>Define the application under test</CardDescription>
        </CardHeader>
        <CardContent>
          <ProjectForm action={createProject} submitLabel="Create project" />
        </CardContent>
      </Card>
    </div>
  );
}
