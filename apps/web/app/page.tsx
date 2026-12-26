import { probabilityOfAtLeast } from "@arcanum/core";

export default function Home() {
  const chance = probabilityOfAtLeast(
    { deckSize: 99, successes: 37, draws: 7 },
    3,
  );
  return (
    <main>
      <h1>Arcanum</h1>
      <p>
        With 37 lands in a 99-card library, an opening seven has at least three
        lands {(chance * 100).toFixed(1)}% of the time.
      </p>
      <footer>
        <small>
          Arcanum is unofficial Fan Content permitted under the Fan Content
          Policy. Not approved/endorsed by Wizards. Portions of the materials
          used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
        </small>
      </footer>
    </main>
  );
}
