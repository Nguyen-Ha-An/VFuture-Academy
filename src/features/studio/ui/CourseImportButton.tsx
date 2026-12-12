'use client';

import { CourseAdvancedTools } from './CourseAdvancedTools';
import { ImportDialog } from './ImportDialog';
import type { CourseCreationTarget } from '../course-creation';

export function CourseImportButton({ creationTarget }: { creationTarget?: CourseCreationTarget }) {
  return <CourseAdvancedTools><ImportDialog courseId="" manifest={null} items={{}} createOnly canCreate creationTarget={creationTarget} onApply={() => undefined} /></CourseAdvancedTools>;
}
