import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SiteFooter } from "@/components/site-footer";

import PrivacyPage from "./page";
import TermsPage from "../terms/page";

/**
 * These pages make claims a reader is entitled to rely on. The tests pin the ones
 * that would be *lies* if the implementation changed underneath them, not the
 * prose — what the model provider may do with the text most of all.
 */
describe("the privacy page", () => {
  it("says the original file is not kept", () => {
    // ADR 009: extracted text is stored, uploads are discarded. It is the part
    // of this system most worth stating, and the part most easily broken by a
    // future change that adds object storage.
    render(<PrivacyPage />);

    expect(screen.getByText(/never the original files/i)).toBeInTheDocument();
  });

  it("describes the tier the deployment is actually on", () => {
    // Pinned because it is the one claim on this page that is bought rather than
    // built: it holds only while the Google project has billing attached, and a
    // page promising more than the deployment delivers is the failure to avoid.
    render(<PrivacyPage />);

    // Both places, not one: the summary at the top and the section that explains
    // it have to agree, or a reader gets the answer that scrolls past first.
    expect(screen.getAllByText(/paid tier/i)).toHaveLength(2);
    expect(
      screen.getByText(/not used to train or improve their models/i),
    ).toBeInTheDocument();
  });

  it("names every processor that receives data", () => {
    // A subprocessor list that omits one is worse than none.
    render(<PrivacyPage />);

    // Scoped to the section, not the page: several are named twice on purpose —
    // the hosting section says where things run — so a page-wide search reports
    // a processor as listed when only the other mention survives.
    const listed = within(
      screen
        .getByRole("heading", { name: /who else processes it/i })
        .closest("section")!,
    );

    for (const name of [
      /Google \(Gemini API\)/,
      /Vercel/,
      /Neon/,
      /GitHub/,
      /Scaleway/,
    ]) {
      expect(listed.getAllByText(name).length).toBeGreaterThan(0);
    }
  });

  it("names both sign-in providers, not only the first one", () => {
    // Google reaches this list by two routes and the page named only one, so
    // signing in with Google was processing the page did not disclose.
    render(<PrivacyPage />);

    expect(screen.getByText(/GitHub or Google/)).toBeInTheDocument();
    expect(screen.getByText(/whichever you sign in with/i)).toBeInTheDocument();
  });

  it("names the tokens a linked provider leaves behind", () => {
    // The `accounts` row holds `access_token`, `id_token` and the account id at
    // that provider. `listSignInMethods` selects two columns *because* of them,
    // so the codebase knew; the page was the one place that did not.
    render(<PrivacyPage />);

    expect(
      screen.getByText(/the tokens it issued when you signed in/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/nothing in this project uses them to read anything/i),
    ).toBeInTheDocument();
  });

  it("names the avatar URL a provider hands over", () => {
    // `users.image` has been written by the adapter since the first OAuth
    // sign-in and read by nothing. A list of what is stored that omits a row
    // the database holds is the defect, whether or not anything renders it.
    render(<PrivacyPage />);

    expect(
      screen.getByText(/link to the profile picture held by that provider/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/never copied here and is not shown anywhere/i),
    ).toBeInTheDocument();
  });

  it("states the sender's obligation without overstating it", () => {
    // ADR 052 reads Article 11.2.2 as a notification duty, not a prohibition —
    // and the page shipped in the same branch claiming the stronger version. A
    // residency claim stronger than its source is what this milestone opened by
    // disqualifying a vendor over.
    render(<PrivacyPage />);

    expect(screen.getByText(/tell us in advance/i)).toBeInTheDocument();
    expect(
      screen.getByText(/not a guarantee that data never leaves/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/commits to storing personal data in the European/i),
    ).not.toBeInTheDocument();
  });

  it("does not answer 'where is it stored' with a sending region", () => {
    // The distinction the whole vendor check turns on: Resend would have passed
    // a page that treats "sent from Paris" as a storage answer.
    render(<PrivacyPage />);

    const stored = within(
      screen
        .getByRole("heading", { name: /where it is stored/i })
        .closest("section")!,
    );

    expect(stored.queryByText(/Scaleway/)).not.toBeInTheDocument();
    expect(
      stored.getByText(/separate question from where we send it/i),
    ).toBeInTheDocument();
  });

  it("describes an account that no provider vouched for", () => {
    // With an email link there is no provider and no profile name, and the page
    // described only the provider case for a whole milestone.
    render(<PrivacyPage />);

    expect(
      screen.getByText(/you type the address yourself/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/if you use one at all/i)).toBeInTheDocument();
  });

  it("discloses the sign-in link row, and how long it lives", () => {
    // A table holding an address in the clear that nothing on the page named.
    render(<PrivacyPage />);

    expect(screen.getByText(/a hash of the link/i)).toBeInTheDocument();
    expect(screen.getByText(/lasts 15 minutes/i)).toBeInTheDocument();
  });

  it("says which record deletion cannot reach", () => {
    // Keyed on a hash of the address, not on the account, so "every usage
    // record" was a promise the code does not keep.
    render(<PrivacyPage />);

    expect(
      screen.getByText(/cannot reach is the count of sign-in links/i),
    ).toBeInTheDocument();
  });

  it("states the region and the retention window", () => {
    render(<PrivacyPage />);

    expect(screen.getByText(/Frankfurt/)).toBeInTheDocument();
    expect(screen.getByText(/kept for 30 days/i)).toBeInTheDocument();
  });

  // What is stored is pinned by the chat route's test "a guest asking the demo";
  // this pins only that the page says it.
  it("says a guest's questions are not stored, and what is", () => {
    render(<PrivacyPage />);

    expect(
      screen.getByText(/questions and answers are never stored/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/guest cookie.s id and a hash of the network address/i),
    ).toBeInTheDocument();
  });

  it("says local mode's documents are not stored on our servers", () => {
    // The claim local mode exists to make. It stops being true the moment any
    // part of that path sends a document anywhere.
    render(<PrivacyPage />);

    expect(
      screen.getByText(/never uploaded, no processor below receives them/i),
    ).toBeInTheDocument();
  });

  it("names both downloads local mode makes, with their sizes", () => {
    // The mode claims nothing leaves the machine, and two model downloads do
    // leave it. Sizes because 884 MB is a thing a reader on a phone plan needs
    // told before it starts, not after.
    render(<PrivacyPage />);

    expect(screen.getByText(/downloads two models from/i)).toBeInTheDocument();
    expect(screen.getByText(/128 MB/)).toBeInTheDocument();
    expect(screen.getByText(/756 MB/)).toBeInTheDocument();
    expect(screen.getByText(/no document text is sent/i)).toBeInTheDocument();
  });

  it("says what account deletion does not reach", () => {
    // The page promised deletion removes "everything". A store the server
    // cannot see makes that a lie unless the exception is stated, and an
    // unstated exception in a deletion promise is the worst kind.
    render(<PrivacyPage />);

    expect(
      screen.getByText(/deletes everything on our servers/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/does not reach documents stored in your browser/i),
    ).toBeInTheDocument();
  });

  it("says what deleting a document takes out of earlier answers", () => {
    render(<PrivacyPage />);

    expect(
      screen.getByText(/clears its passages from the answers that used them/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /answers themselves stay, with the name of the file, the pages they cite and any of its words they repeat/i,
      ),
    ).toBeInTheDocument();
  });

  it("says how long the database host can still restore what was deleted", () => {
    render(<PrivacyPage />);

    expect(screen.getByText(/keeps six hours of history/i)).toBeInTheDocument();
  });

  it("warns that browser storage is shared with anyone using the computer", () => {
    // The consequence a reader will not derive on their own: this data belongs
    // to the browser profile, not the account, so signing out leaves it there.
    render(<PrivacyPage />);

    expect(
      screen.getByText(/signing out does not clear it/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/anyone else using this browser/i),
    ).toBeInTheDocument();
  });

  it("carries the landmark the skip link points at", () => {
    // Every route has to, or "Skip to main content" lands nowhere.
    const { container } = render(<PrivacyPage />);

    expect(container.querySelector("main#main")).not.toBeNull();
  });
});

describe("the terms page", () => {
  it("says answers are checkable rather than correct", () => {
    // The honest claim, and the one the whole citation design supports. Saying
    // more than this would be the failure the project exists to avoid.
    render(<TermsPage />);

    expect(screen.getByText(/checkable/i)).toBeInTheDocument();
  });

  it("repeats the upload warning rather than only linking to it", () => {
    render(<TermsPage />);

    expect(
      screen.getByText(/do not upload confidential material/i),
    ).toBeInTheDocument();
  });

  it("says the uploader keeps ownership", () => {
    render(<TermsPage />);

    expect(
      screen.getByText(/gives this project no ownership/i),
    ).toBeInTheDocument();
  });

  it("limits the no-training claim to what this project controls", () => {
    /*
      The privacy page states that Google's free tier may use submitted content
      to improve its services. A flat "never used for training" here would
      contradict it, and the contradiction would favor whichever page a reader
      saw second. The scope is the whole claim.
    */
    render(<TermsPage />);

    expect(
      screen.getByText(/under this project(’|')s control/i),
    ).toBeInTheDocument();
  });

  // The behavior is pinned by the chat route's test "a signed-in reader of the
  // read-only demo"; this pins only the sentence.
  it("says no demo conversation is saved, signed in or not", () => {
    render(<TermsPage />);

    expect(
      screen.getByText(/not saved, signed in or not/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/saved to your own history/i),
    ).not.toBeInTheDocument();
  });

  it("carries the landmark the skip link points at", () => {
    const { container } = render(<TermsPage />);

    expect(container.querySelector("main#main")).not.toBeNull();
  });
});

describe("the contact route these pages promise", () => {
  it("sends the reader to a page of ours, not straight to a third party", () => {
    // One route to change when an address exists, rather than every page that
    // promises one. This sentence shipped once pointing at nothing at all.
    render(<PrivacyPage />);

    expect(screen.getByRole("link", { name: /contact page/i })).toHaveAttribute(
      "href",
      "/contact",
    );
  });

  it("is reachable from the footer on every page", () => {
    render(<SiteFooter />);

    expect(screen.getByRole("link", { name: /contact/i })).toHaveAttribute(
      "href",
      "/contact",
    );
  });
});

describe("the way into local mode", () => {
  it("is reachable from the footer, flagged as experimental", () => {
    // The only entry point in the app: before this, /local was reachable only
    // by typing the URL or reading the privacy policy.
    render(<SiteFooter />);

    // One link, so the qualifier is part of what a reader clicks and what a
    // screen reader announces as the destination.
    expect(
      screen.getByRole("link", { name: "Local mode (Experimental)" }),
    ).toHaveAttribute("href", "/local");
  });
});

describe("the cookie list", () => {
  it("gives each cookie the lifetime it is set with", () => {
    // Literal on purpose: the page renders from the constants, so a changed
    // lifetime would change the page silently. This is where it gets noticed.
    render(<PrivacyPage />);

    const cookies = within(
      screen.getByRole("heading", { name: "Cookies" }).closest("section")!,
    );

    expect(
      cookies.getByText(/for 30 days from when you sign in, however often/),
    ).toBeInTheDocument();
    expect(
      cookies.getByText(/without an account, for a day/),
    ).toBeInTheDocument();
    expect(
      cookies.getByText(/when you pick one, for a year/),
    ).toBeInTheDocument();
    expect(
      cookies.getByText(/you started, for 15 minutes/),
    ).toBeInTheDocument();
  });

  it("is linked from the footer on every page", () => {
    render(<SiteFooter />);

    expect(screen.getByRole("link", { name: "Cookies" })).toHaveAttribute(
      "href",
      "/privacy#cookies",
    );
  });
});
