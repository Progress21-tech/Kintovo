"use client";

import { useDraftAction } from "@/components/useDraftAction";

import { useRef, useState } from "react";
import { createProjectBrief } from "@/app/workspace/actions";
import { ScopeBrainstorm } from "./ScopeBrainstorm";
import type { ScopeChatMessage } from "@/server/scope-service";
import type { ScopePlan } from "@/server/scoping";

type OrganisationOption = { id: string; name: string };

export function BriefForm({ organisations, aiConfigured }: { organisations: OrganisationOption[]; aiConfigured: boolean }) {
  const { state, action, pending, onReset } = useDraftAction(createProjectBrief);
  const formRef = useRef<HTMLFormElement>(null);
  const [aiConsent, setAiConsent] = useState(false);
  const [conversation, setConversation] = useState<ScopeChatMessage[]>([]);
  const [scopeDraftPlan, setScopeDraftPlan] = useState<ScopePlan | null>(null);
  const [issues, setIssues] = useState<{ name: string; label: string; message: string }[]>([]);
  function updateIssues(form: HTMLFormElement) {
    const fields = Array.from(form.elements).filter((field): field is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
      field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement);
    setIssues(fields.filter((field) => !field.validity.valid).map((field) => ({
      name: field.name, label: field.labels?.[0]?.firstChild?.textContent?.trim() || field.name, message: field.validationMessage,
    })));
  }
  return <form onInvalid={(event) => updateIssues(event.currentTarget)} onInput={(event) => { if (issues.length) updateIssues(event.currentTarget); }} action={action} onReset={onReset} className="panel form-panel" ref={formRef}>
    {issues.length > 0 && <div className="form-alert" role="alert"><strong>Review the following fields</strong><ul>{issues.map((issue) =>
      <li key={issue.name}><button type="button" className="validation-link" onClick={() => {
        const field = formRef.current?.elements.namedItem(issue.name);
        if (field instanceof HTMLElement) field.focus();
      }}>{issue.label}</button> · {issue.message}</li>)}</ul></div>}
    <div className="form-section"><h2>Start with the outcome</h2><p>Tell us what you want to accomplish. This brief is saved as a draft so you can return and refine it.</p>
      <div className="field-grid">
        {organisations.length > 1 ? <label>Organisation<select name="organisationId">{organisations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</select></label> : <input type="hidden" name="organisationId" value={organisations[0]?.id ?? ""} />}
        <label>Project title (required)<input name="title" placeholder="e.g. Introduce our app to Nigerian students" minLength={4} maxLength={120} required /></label>
        <label className="span-two">What are you trying to achieve?<span className="field-note">Required. Describe the result in at least 30 characters.</span><textarea name="objective" placeholder="We want to introduce our productivity app to university students and young professionals in Nigeria…" minLength={30} maxLength={5000} required /></label>
        <label>Target market (required)<input name="targetMarket" defaultValue="Nigeria" required /></label>
        <label>Target audience<input name="targetAudience" placeholder="Who do you want to reach?" maxLength={600} /></label>
      </div>
    </div>
    <div className="form-section"><h2>Your starting point</h2><p>These details help people understand the context and constraints around the work.</p>
      <div className="field-grid">
        <label>Current market presence<textarea name="currentPresence" placeholder="What is already in place?" maxLength={1000} /></label>
        <label>Capabilities you already have<textarea name="currentCapabilities" placeholder="People, partners, tools, or skills available" maxLength={1000} /></label>
        <label>What have you tried so far?<textarea name="previousAttempts" placeholder="Optional" maxLength={1000} /></label>
        <label>Existing resources<textarea name="existingResources" placeholder="Assets, data, or partners you can share" maxLength={1000} /></label>
      </div>
    </div>
    <div className="form-section"><h2>Scope and timing</h2><p>Budget and timing are planning inputs. They do not create a payment obligation.</p>
      <div className="field-grid">
        <label>Minimum budget<input type="number" name="budgetMin" min="0" step="1" placeholder="Optional" /></label>
        <label>Maximum budget<input type="number" name="budgetMax" min="0" step="1" placeholder="Optional" /></label>
        <label>Currency<select name="currency" defaultValue="NGN"><option value="NGN">NGN · Nigerian naira</option><option value="USD">USD · US dollar</option><option value="GBP">GBP · Pound sterling</option><option value="EUR">EUR · Euro</option></select></label>
        <label>Target deadline<input type="date" name="deadline" /></label>
        <fieldset className="span-two engagement">
          <legend>How would you like to engage?</legend>
          <div>
            {[
              ["UNDECIDED", "Plan first", "Decide after you review the workstreams."],
              ["INDIVIDUAL", "Hire one specialist", "One person for a defined piece of work."],
              ["TEAM", "Assemble a team", "Bring different skills together across the project."],
            ].map(([value, title, description]) => (
              <label key={value}>
                <input type="radio" name="path" value={value} defaultChecked={value === "UNDECIDED"} />
                <span><strong>{title}</strong><small>{description}</small></span>
              </label>
            ))}
          </div>
        </fieldset>
        <label>Expected outcomes<input name="expectedOutcomes" placeholder="How will you know this work succeeded?" maxLength={1000} /></label>
        <label className="span-two">Constraints or requirements<textarea name="constraints" placeholder="Timing, location, access, compliance, or other constraints" maxLength={1500} /></label>
        <label className="span-two">Anything else to know?<textarea name="additionalInformation" placeholder="Optional context" maxLength={1500} /></label>
      </div>
    </div>
    {aiConfigured ? <label className="scope-ai-consent"><input type="checkbox" name="aiConsent" checked={aiConsent} onChange={(event) => { setAiConsent(event.target.checked); if (!event.target.checked) { setConversation([]); setScopeDraftPlan(null); } }} /><span><strong>Use AI for workstream recommendations and brainstorming</strong><small>If selected, your goal, project details, and any brainstorming messages are sent to the configured AI provider. The Google Gemini free tier may use submitted content to improve Google products. Avoid confidential personal or business information. Leave unchecked for local rules-based suggestions.</small></span></label> : <div className="scope-ai-status" role="status"><strong>AI recommendations are not connected</strong><span>You can save this brief with rules-based suggestions and edit the workstreams before submitting.</span></div>}
    {aiConsent && <><input type="hidden" name="scopeConversation" value={JSON.stringify(conversation)} /><input type="hidden" name="scopeDraftPlan" value={scopeDraftPlan ? JSON.stringify(scopeDraftPlan) : ""} /><ScopeBrainstorm formRef={formRef} conversation={conversation} onConversationChange={setConversation} plan={scopeDraftPlan} onPlanChange={setScopeDraftPlan} /></>}
    {state.error && <p className="form-alert" role="alert">{state.error}</p>}
    <div className="form-actions"><button className="button button-primary" disabled={pending}>{pending ? "Saving brief…" : "Save draft and review plan"}</button></div>
  </form>;
}
