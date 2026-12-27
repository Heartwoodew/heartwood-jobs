export function recordQuizAnswer(stats, cardId, topic, correct) {
    const card = stats.byCard[cardId] ?? { correct: 0, wrong: 0 };
    const topicTally = stats.byTopic[topic] ?? { correct: 0, wrong: 0 };
    return {
        byCard: {
            ...stats.byCard,
            [cardId]: {
                correct: card.correct + (correct ? 1 : 0),
                wrong: card.wrong + (correct ? 0 : 1),
            },
        },
        byTopic: {
            ...stats.byTopic,
            [topic]: {
                correct: topicTally.correct + (correct ? 1 : 0),
                wrong: topicTally.wrong + (correct ? 0 : 1),
            },
        },
    };
}
