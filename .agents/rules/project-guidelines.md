---
trigger: always_on
---

# Total-English Project Guidelines

## 1. User-Facing Language — Highest Priority

All user-facing content must use:
- Simple English
- Natural English
- Clear and easy-to-read English

This includes, but is not limited to:
- UI labels, buttons, and navigation
- Page titles and help text
- Empty states and error messages
- Tooltips and onboarding content
- Settings descriptions and feature introductions

Unless a specific feature explicitly requires Chinese:
**Chinese must not appear in the user interface.**

Do not write Chinese directly into the product interface just because developers, users, or Agents communicate in Chinese.

This rule strictly constrains user-facing content. It does not require:
- Users and Agents to communicate in English
- Internal analysis to be in English
- Technical documentation or internal code comments to be in English

## 2. Preserve Existing Product Behavior

Total-English is an active, real-world project. Before modifying functionality:
- Understand the existing implementation
- Read relevant code and project documentation
- Check relevant database and API behaviors
- Identify existing user behaviors for current features

Do not treat existing features as a new project to be re-implemented from scratch.

Prioritize: **extend / fix / improve existing implementation**
Rather than: **replace or rebuild without necessity**

Do not change unrelated product behaviors without explicit requirements.

## 3. Keep the Product Simple

The Total-English product experience should remain:
- Simple and clear
- Focused with low cognitive load
- Consistent

Do not add the following just for visual flair or "feature richness":
- Unnecessary UI elements
- Complex operational steps
- Over-configuration
- Redundant prompts or unrelated features

New features should blend naturally into the existing product structure and design language.

## 4. Preserve Existing Architecture and Technology Choices

Prioritize using the project's existing:
- Architecture
- Components and utilities
- API and database patterns
- Styling conventions

Do not do the following due to personal preference:
- Change frameworks or introduce new large component libraries
- Introduce new state management solutions
- Refactor unrelated modules
- Replace existing implementation methods

Standard features should use the smallest, most maintainable implementation. Before adding a new dependency, consider if it's truly necessary, if the project can already achieve the goal, and the long-term maintenance cost.

## 5. Data Safety and Backward Compatibility

Total-English contains real learning data. Any modifications involving:
- SQLite schema
- Words, meanings, sentences
- Review data, annotations, books, webpages
- User settings and learning history

Must prioritize protecting existing data. 

For the sake of convenience, do not:
- Clear the database or delete existing data
- Rebuild the database and lose historical content
- Silently change the semantic meaning of existing data

When schema changes are required, prioritize backward-compatible migrations/upgrades. If there is a risk of data loss, it must be explicitly reported before execution.

## 6. UI and Interaction Consistency

When modifying the UI, prioritize reusing existing:
- Layouts and components
- Spacing, typography, and color systems
- Interaction patterns

A localized feature should not unnecessarily redesign the entire product. If a new design conflicts with the existing UI, explain the conflict first rather than silently creating a different visual system.

## 7. Real Runtime Verification

Features that can be executed in Total-English should be verified in a real runtime environment. 

Specifically:
- **Web UI**: Start the application and verify using a browser.
- **Interaction**: Actually click, type, navigate, and perform the user flow.
- **API**: Perform real requests whenever possible.
- **Database behavior**: Verify without destroying real user data.
- **Build**: Modifications affecting the build should include actual build execution.

Do not judge functionality solely by reading code and assuming "it should work." If something cannot be verified, explicitly mark it as: `NOT TESTED`.

## 8. Browser QA for User-Facing Features

For user-facing Web features, QA should prioritize using the currently configured browser testing capabilities for real verification. This includes checking:
- Page loading and routing
- Button clickability and form operability
- Correct UI state transitions
- Real completion of user flows

Code Review cannot replace executable Browser QA.

## 9. Do Not Invent Project Facts

If the project lacks explicit documentation for a:
- Product decision or business rule
- Architecture decision
- Data definition or intended behavior

Do not treat it as an official product rule just because the existing code "looks like it."

Explicitly differentiate between:
- Existing confirmed behavior
- Product requirement
- Technical implementation
- Assumption

Major uncertainties should be confirmed with the user.

## 10. Git and Delivery Readiness

When completing a formal development task, ensure the related changes are in a deliverable state. 

Where applicable, this means:
- Modifications are complete and necessary tests are executed
- Build is verified and known issues are explicitly reported
- Git workspace state is clean
- Intended code changes are correctly version-controlled

For the formal delivery process, the goal is to make the final deployment operation as simple as possible. Since this project conventionally uses `git push origin` as the final release/sync action, complete the necessary Git preparations before delivery so the user doesn't have to manually organize a large Git state.

However, do not execute high-risk Git operations automatically without explicit authorization.

## 11. Documentation Boundary

This Project Rule file only stores long-term, stable Total-English project constraints.

Do not stuff the following into `project-guidelines.md`:
- Requirements for a single feature
- Current bugs
- Temporary development tasks or QA results
- One-off technical implementation plans

Such content should be placed in: Product Documentation, Feature Documentation, or QA/Implementation sections. Keep Project Rules concise, stable, and maintainable over the long term.
