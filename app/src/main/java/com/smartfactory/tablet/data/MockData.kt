package com.smartfactory.tablet.data

/** Checklist mẫu (chưa có bảng câu hỏi trong DB — UI giữ cố định). */
object MockData {
    const val DEMO_PASSWORD = "123456"

    val tabletAccounts = listOf(
        AuthUser(100, "worker1", UserType.Worker),
        AuthUser(101, "worker2", UserType.Worker),
        AuthUser(102, "worker3", UserType.Worker),
        AuthUser(103, "worker4", UserType.Worker),
        AuthUser(104, "worker5", UserType.Worker),
        AuthUser(105, "checker1", UserType.Checker),
    )

    val sampleChecklist = Checklist(
        deviceId = "0",
        groups = listOf(
            ChecklistGroup(
                "g1",
                "I. Hệ thống an toàn",
                listOf(
                    Question("q1", "Kiểm tra nút dừng khẩn cấp (E-Stop)", "Nhấn thử và xác nhận hệ thống dừng < 1s"),
                    Question("q2", "Cảm biến an toàn vùng nguy hiểm hoạt động"),
                    Question("q3", "Còi và đèn cảnh báo còn nguyên vẹn"),
                ),
            ),
            ChecklistGroup(
                "g2",
                "II. Cơ khí & Truyền động",
                listOf(
                    Question("q4", "Kiểm tra độ căng dây đai"),
                    Question("q5", "Bôi trơn vòng bi & khớp nối"),
                    Question("q6", "Bulông cố định không lỏng"),
                    Question("q7", "Không có tiếng ồn lạ khi vận hành thử"),
                ),
            ),
            ChecklistGroup(
                "g3",
                "III. Điện & Điều khiển",
                listOf(
                    Question("q8", "Tủ điện sạch, không ẩm mốc"),
                    Question("q9", "Đầu nối cáp chắc chắn, không cháy xém"),
                    Question("q10", "Đèn báo trạng thái HMI hiển thị đúng"),
                ),
            ),
            ChecklistGroup(
                "g4",
                "IV. Vệ sinh & Môi trường",
                listOf(
                    Question("q11", "Khu vực máy sạch, không rò dầu"),
                    Question("q12", "Thùng chứa chất thải đúng nơi quy định"),
                ),
            ),
        ),
    )
}
