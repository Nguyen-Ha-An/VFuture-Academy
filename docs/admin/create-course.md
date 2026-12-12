# Create a course with the prompt pack

Open the bilingual **Staff quick start** from Studio → Courses for the everyday workflow. Editors need course creation and editing permissions in the active scope.

## 1. Create the workspace

1. Open `/studio/courses` and check the scope at the top of Studio. Select **Central** for shared content or your school for a school-owned course.
2. Select **New course**. Check **Who can edit?** and **Who can learn?**. In Central, choose **All Academy learners** or **Selected schools**. School scope sets both to the owning school. Eligible global courses can appear in the public catalog after publication.
3. Choose a stable kebab-case course ID. IDs are permanent references. Select Vietnamese and/or English and set the default language, pathway, and level.
4. Create the draft and open its workspace. When importing a new course, Central uses the audience in the course document and school scope uses the owning school.

## 2. Edit and preview

Open an item from **Course outline**. On a phone, open **Course contents** first, then use **Preview** to see the lesson as a learner. Use **Editing language** to edit the Vietnamese and English versions independently. Valid edits autosave. If the editor offers local recovery, compare the saved time before restoring or download the edits for later.

An assignment without scoring criteria or a passing score receives feedback only. To score an assignment, use **Grading → Add Rubric**. Name each criterion and set a positive maximum. Each level needs a name and a distinct score within that criterion’s range. A passing score cannot exceed the total. These publication checks also cover assignments inside lessons.

**Advanced tools** contains the JSON editor, import, export and published versions. Restoring an older version changes the working draft and leaves the published version intact.

## 3. Generate from a prompt

Use the workspace prompt-pack action for the selected document. The server builds the prompt from the current draft and supports `outline`, `lesson`, `exam`, `quiz`, and `translate` prompts. If the UI control is unavailable, an authenticated editor can retrieve the same text from:

```text
GET /api/v1/studio/prompt-pack?courseId=<course-id>&kind=<kind>&itemId=<item-id>&locale=vi
```

`itemId` is needed for item-level prompts. Paste the prompt into the approved content-generation tool. Never include learner names, email addresses, submissions, access tokens, or other personal data. Ask for JSON only and do not weaken the prompt's schema, localization, age-range, media-host, or answer-key rules.

## 4. Import and review

1. Paste the generated JSON into the correct manifest or item editor.
2. Fix parse and schema errors before content review. Do not silence diagnostics by deleting required learning outcomes, grading data, alt text, or translations.
3. Review every visible string in Vietnamese and English. Machine translation is a draft, not an approval.
4. Preview every lesson, quiz, exam, assignment, resource link, and opportunity link.
5. Save the draft, reload the workspace, and confirm the saved content still renders.

Continue with the [publishing checklist](publishing-checklist.md). Generated content is untrusted until a human reviewer completes that checklist.
