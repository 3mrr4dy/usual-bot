#if os(macOS)
    import AppKit
    import HermesKit
    import Testing

    @testable import UsualUI

    @MainActor
    struct MacIntakeTests {
        @Test func aLateFileCannotEnterANewWorkspace() async throws {
            let file = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
            try Data("selected".utf8).write(to: file)
            defer { try? FileManager.default.removeItem(at: file) }
            let intake = MacIntake()
            #expect(intake.add([file]))
            intake.clear()
            intake.text = "new profile"
            await Task.yield()
            #expect(intake.text == "new profile" && intake.files.isEmpty && !intake.busy)
        }

        @Test func readsOnlyTheOfferedBoardAndRespectsExistingText() {
            let intake = MacIntake()
            let board = NSPasteboard.withUniqueName()
            defer { board.releaseGlobally() }
            intake.text = "draft"
            board.setString("الجزء المحدد", forType: .string)
            #expect(intake.read(board))
            #expect(intake.text == "draft\n\nالجزء المحدد")
            #expect(intake.files.isEmpty)
        }

        @Test func theAppCatalogWorksOfflineInBothLanguages() {
            #expect(ServiceMarks.key("mcp-server-github") == "github")
            #expect(ServiceMarks.key("Google Drive") == "googledrive")
            #expect(ServiceMarks.key("Harkbook Write") == "harkbook")
            #expect(ServiceMarks.key("unknown_service") == nil)
            #expect(ServiceMarks.keywords("Harkbook").contains("تجديدات"))
            #expect(ServiceMarks.image("Harkbook", dark: true) != nil)
        }

        @Test func theMacCannotSendThroughAnOldOrUnknownDestination() throws {
            let model = AppModel.demo()
            let gateway = try #require(model.activeGateway?.id)
            let row = try #require(model.sessionRows.first)
            let bot = try #require(model.sessionContact(for: row.id))
            let thread = model.thread(for: bot)
            let before = thread.state.items.count
            let file = Attachment(name: "item.txt", data: Data("file".utf8))
            model.drafts[row.id] = "old"
            #expect(!model.addMacDraft(text: "wrong", files: [file], to: row.id, gateway: "other"))
            #expect(!model.addMacDraft(text: "wrong", files: [], to: "session:none:unknown", gateway: gateway))
            #expect(model.drafts[row.id] == "old" && thread.returnedAttachments.isEmpty)
            #expect(model.addMacDraft(text: "new", files: [file], to: row.id, gateway: gateway))
            #expect(model.drafts[row.id] == "old\n\nnew")
            #expect(thread.state.items.count == before && thread.returnedAttachments == [file])
            #expect(model.requestedContactID == row.id)
        }
    }
#endif
